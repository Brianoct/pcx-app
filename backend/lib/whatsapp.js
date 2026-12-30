const { WebSocketServer } = require('ws');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { pool } = require('../db');
const { isSandboxRequest } = require('./requestContext');
const { ROLE_KEYS, normalizeRole } = require('./rbac');
const { alsoSells } = require('./secondRole');
const { isSessionCurrent } = require('./session');
const { createHttpError, parseJsonInput, parseOptionalBoolean } = require('./util');

const whatsappWsServer = new WebSocketServer({ noServer: true });

const whatsappWsClients = new Set();

const WHATSAPP_VERIFY_TOKEN = String(process.env.WHATSAPP_VERIFY_TOKEN || '').trim();

const WHATSAPP_ACCESS_TOKEN = String(process.env.WHATSAPP_ACCESS_TOKEN || process.env.WHATSAPP_TOKEN || '').trim();

const WHATSAPP_PHONE_NUMBER_ID = String(process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();

const WHATSAPP_GRAPH_VERSION = String(process.env.WHATSAPP_GRAPH_VERSION || 'v20.0').trim();

const WHATSAPP_API_BASE = String(process.env.WHATSAPP_API_BASE || 'https://graph.facebook.com').trim();

const WHATSAPP_APP_SECRET = String(process.env.WHATSAPP_APP_SECRET || '').trim();
// Opt-out escape hatch for local dev only. Without a configured app secret the
// inbound webhook cannot verify signatures, so it fails closed unless this is set.
const WHATSAPP_WEBHOOK_ALLOW_UNSIGNED =
  String(process.env.WHATSAPP_WEBHOOK_ALLOW_UNSIGNED || '').trim().toLowerCase() === 'true';
let warnedUnsignedWebhook = false;

const WHATSAPP_OUTBOUND_TYPES = new Set(['text', 'image', 'video', 'audio', 'document', 'location', 'contacts', 'interactive', 'template']);

const WHATSAPP_PIPELINE_STAGES = ['new', 'qualified', 'quoted', 'negotiation', 'won', 'lost'];

const WHATSAPP_FOLLOWUP_STATUSES = ['pending', 'done', 'cancelled'];

const WHATSAPP_MEDIA_UPLOAD_MAX_BYTES = 16 * 1024 * 1024;

// Despliegue por fases de la bandeja (Admin -> Paneles). Admin siempre entra.
//  - whatsapp_inbox_lider: el líder de ventas ve y asigna TODAS las conversaciones.
//  - whatsapp_inbox_ventas: cada vendedor ve y responde SOLO las suyas (el
//    líder también queda habilitado con esta).
const WHATSAPP_INBOX_FLAG_LIDER = 'whatsapp_inbox_lider';
const WHATSAPP_INBOX_FLAG_VENTAS = 'whatsapp_inbox_ventas';
// Reparto automático de conversaciones nuevas (Admin -> Paneles). Apagado: los
// mensajes entran y se guardan igual, pero la conversación queda SIN asignar
// (etapa de solo monitoreo). Encendido: cartera primero, luego round robin.
// Asignar a mano desde la bandeja funciona siempre.
const WHATSAPP_AUTO_ASSIGN_FLAG = 'whatsapp_auto_assign';

// Ids de los botones del mensaje «¿Prefieres que te llamemos?».
const WHATSAPP_CALLBACK_YES_ID = 'pcx_callback_yes';
const WHATSAPP_CALLBACK_NO_ID = 'pcx_callback_no';

const whatsappMediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: WHATSAPP_MEDIA_UPLOAD_MAX_BYTES
  }
});

let whatsappWsGatewayReady = false;

const normalizeWhatsAppPhone = (value = '') => String(value || '').replace(/\D/g, '').trim();

const normalizeWhatsAppPipelineStage = (value = '') => {
  const stage = String(value || '').trim().toLowerCase();
  return WHATSAPP_PIPELINE_STAGES.includes(stage) ? stage : 'new';
};

const normalizeWhatsAppFollowupStatus = (value = '') => {
  const status = String(value || '').trim().toLowerCase();
  return WHATSAPP_FOLLOWUP_STATUSES.includes(status) ? status : 'pending';
};

const guessWhatsAppMessageTypeFromMime = (mimeType = '', filename = '') => {
  const mime = String(mimeType || '').trim().toLowerCase();
  const lowerName = String(filename || '').trim().toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === 'application/pdf') return 'document';
  if (mime) return 'document';
  if (/\.(png|jpg|jpeg|webp|gif|bmp|svg)$/.test(lowerName)) return 'image';
  if (/\.(mp4|mov|avi|mkv|webm)$/.test(lowerName)) return 'video';
  if (/\.(mp3|wav|ogg|m4a|aac|flac|opus)$/.test(lowerName)) return 'audio';
  return 'document';
};

const notifyWhatsAppInboxRealtime = (event, payload = {}) => {
  if (!event || whatsappWsClients.size === 0) return;
  const message = JSON.stringify({
    channel: 'whatsapp_inbox',
    event: String(event).trim(),
    payload,
    emitted_at: new Date().toISOString()
  });
  // Quien solo ve sus conversaciones (vendedores) recibe un aviso sin
  // contenido: «algo cambió». Su pantalla vuelve a pedir la lista, y el
  // servidor le devuelve únicamente lo suyo. Así el canal en vivo nunca le
  // muestra datos de una conversación ajena.
  const signal = JSON.stringify({ channel: 'whatsapp_inbox', event: 'refresh', payload: {}, emitted_at: new Date().toISOString() });
  for (const client of whatsappWsClients) {
    if (!client || client.readyState !== 1) continue;
    try {
      client.send(client.user?.scope === 'all' ? message : signal);
    } catch {
      // ignore individual websocket delivery failures
    }
  }
};

// Aviso dirigido: solo a las conexiones de esos usuarios. Lo usan las
// llamadas, cuyos datos de conexión no deben llegar a nadie más.
const notifyWhatsAppUsers = (userIds = [], event, payload = {}) => {
  const ids = new Set((userIds || []).map(Number).filter((id) => Number.isInteger(id) && id > 0));
  if (!event || ids.size === 0) return 0;
  const message = JSON.stringify({ channel: 'whatsapp_call', event: String(event).trim(), payload, emitted_at: new Date().toISOString() });
  let sent = 0;
  for (const client of whatsappWsClients) {
    if (!client || client.readyState !== 1 || !ids.has(Number(client.user?.id))) continue;
    try { client.send(message); sent += 1; } catch { /* conexión caída: se ignora */ }
  }
  return sent;
};

const resolveWebSocketToken = (requestUrl, authHeader = '', hostHeader = 'localhost') => {
  const parsedUrl = new URL(String(requestUrl || '/'), `http://${hostHeader}`);
  const tokenFromQuery = String(parsedUrl.searchParams.get('token') || '').trim();
  if (tokenFromQuery) return tokenFromQuery;
  const header = String(authHeader || '').trim();
  if (header.toLowerCase().startsWith('bearer ')) {
    return header.slice(7).trim();
  }
  return '';
};

const authenticateWhatsAppWsClient = async (token) => {
  if (!token) throw createHttpError(401, 'Token requerido');
  let decoded = null;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    throw createHttpError(403, 'Token inválido');
  }
  const userId = Number(decoded?.id || 0);
  if (!Number.isInteger(userId) || userId <= 0) {
    throw createHttpError(403, 'Token inválido');
  }
  const userRes = await pool.query(
    `SELECT id, email, role, second_role, panel_access, is_active, password_changed_at
     FROM users
     WHERE id = $1
     LIMIT 1`,
    [userId]
  );
  if (userRes.rowCount === 0 || !userRes.rows[0].is_active || !isSessionCurrent(decoded, userRes.rows[0].password_changed_at)) {
    throw createHttpError(403, 'Usuario no autorizado');
  }
  const userRow = userRes.rows[0];
  // Mismo permiso que las rutas de la bandeja: Admin siempre; ventas según
  // los interruptores de fase.
  const access = await resolveWhatsAppInboxAccess(userRow);
  if (!access) {
    throw createHttpError(403, 'Permisos insuficientes');
  }
  return {
    scope: access.scope === 'all' ? 'all' : 'assigned',
    id: Number(userRow.id),
    email: String(userRow.email || '').trim(),
    role: String(userRow.role || '').trim(),
    panel_access: userRow.panel_access || null
  };
};

const initWhatsAppInboxWebSocketGateway = (httpServer) => {
  if (whatsappWsGatewayReady) return;
  whatsappWsGatewayReady = true;

  whatsappWsServer.on('connection', (socket, request, user) => {
    socket.user = user || null;
    whatsappWsClients.add(socket);
    try {
      socket.send(JSON.stringify({
        channel: 'whatsapp_inbox',
        event: 'connected',
        payload: {
          user_id: user?.id || null
        },
        emitted_at: new Date().toISOString()
      }));
    } catch {
      // ignore immediate send error
    }
    socket.on('close', () => {
      whatsappWsClients.delete(socket);
    });
    socket.on('error', () => {
      whatsappWsClients.delete(socket);
    });
    socket.on('message', (raw) => {
      const message = String(raw || '').trim().toLowerCase();
      if (message === 'ping') {
        try {
          socket.send(JSON.stringify({
            channel: 'whatsapp_inbox',
            event: 'pong',
            payload: {},
            emitted_at: new Date().toISOString()
          }));
        } catch {
          // ignore ping response failure
        }
      }
    });
    if (request && typeof request.on === 'function') {
      request.on('close', () => {
        whatsappWsClients.delete(socket);
      });
    }
  });

  httpServer.on('upgrade', async (request, socket, head) => {
    const hostHeader = String(request.headers.host || 'localhost').trim() || 'localhost';
    const parsedUrl = new URL(String(request.url || '/'), `http://${hostHeader}`);
    if (parsedUrl.pathname !== '/ws/whatsapp/inbox') {
      socket.destroy();
      return;
    }
    try {
      const token = resolveWebSocketToken(request.url, request.headers.authorization, hostHeader);
      const user = await authenticateWhatsAppWsClient(token);
      whatsappWsServer.handleUpgrade(request, socket, head, (ws) => {
        whatsappWsServer.emit('connection', ws, request, user);
      });
    } catch {
      try {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      } catch {
        // ignore socket write errors
      }
      socket.destroy();
    }
  });
};

const getWhatsAppMessagePreviewFromPayload = (payload = {}) => {
  const type = String(payload?.type || '').trim().toLowerCase();
  if (type === 'text') return String(payload?.text?.body || '').trim();
  if (type === 'image') return String(payload?.image?.caption || '').trim() || '[Imagen]';
  if (type === 'video') return String(payload?.video?.caption || '').trim() || '[Video]';
  if (type === 'audio') return '[Audio]';
  if (type === 'document') {
    const caption = String(payload?.document?.caption || '').trim();
    const filename = String(payload?.document?.filename || '').trim();
    return caption || filename || '[Documento]';
  }
  if (type === 'location') {
    const name = String(payload?.location?.name || '').trim();
    if (name) return `[Ubicación] ${name}`;
    const latitude = Number(payload?.location?.latitude);
    const longitude = Number(payload?.location?.longitude);
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      return `[Ubicación] ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
    }
    return '[Ubicación]';
  }
  if (type === 'contacts') {
    const first = Array.isArray(payload?.contacts) ? payload.contacts[0] : null;
    const displayName = String(first?.name?.formatted_name || '').trim();
    return displayName ? `[Contacto] ${displayName}` : '[Contacto]';
  }
  if (type === 'interactive') {
    const bodyText = String(payload?.interactive?.body?.text || '').trim();
    const interactiveType = String(payload?.interactive?.type || '').trim();
    if (bodyText) return bodyText;
    if (interactiveType) return `[Interactivo: ${interactiveType}]`;
    return '[Interactivo]';
  }
  if (type === 'template') {
    const templateName = String(payload?.template?.name || '').trim();
    return templateName ? `[Plantilla] ${templateName}` : '[Plantilla]';
  }
  const fallbackType = String(type || 'mensaje').trim();
  return fallbackType ? `[${fallbackType}]` : '';
};

const extractWhatsAppTextBody = (message = {}) => {
  if (!message || typeof message !== 'object') return '';
  if (message.type === 'text') return String(message?.text?.body || '').trim();
  if (message.type === 'button') return String(message?.button?.text || '').trim();
  if (message.type === 'interactive') {
    const buttonReply = String(message?.interactive?.button_reply?.title || '').trim();
    if (buttonReply) return buttonReply;
    const listReply = String(message?.interactive?.list_reply?.title || '').trim();
    if (listReply) return listReply;
    const interactiveBody = String(message?.interactive?.body?.text || '').trim();
    if (interactiveBody) return interactiveBody;
  }
  if (message.type === 'location') {
    const name = String(message?.location?.name || '').trim();
    const address = String(message?.location?.address || '').trim();
    const latitude = Number(message?.location?.latitude);
    const longitude = Number(message?.location?.longitude);
    if (name) return `[Ubicación] ${name}`;
    if (address) return `[Ubicación] ${address}`;
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      return `[Ubicación] ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
    }
    return '[Ubicación]';
  }
  if (message.type === 'contacts') {
    const firstContact = Array.isArray(message?.contacts) ? message.contacts[0] : null;
    const fullName = String(firstContact?.name?.formatted_name || '').trim();
    return fullName ? `[Contacto] ${fullName}` : '[Contacto]';
  }
  if (message.type === 'image') return String(message?.image?.caption || '').trim() || '[Imagen]';
  if (message.type === 'video') return String(message?.video?.caption || '').trim() || '[Video]';
  if (message.type === 'audio') return '[Audio]';
  if (message.type === 'document') {
    return String(message?.document?.caption || '').trim()
      || String(message?.document?.filename || '').trim()
      || '[Documento]';
  }
  if (message.type === 'sticker') return '[Sticker]';
  if (message.type === 'reaction') return String(message?.reaction?.emoji || '').trim() || '[Reacción]';
  const fallbackType = String(message.type || 'mensaje').trim();
  return fallbackType ? `[${fallbackType}]` : '';
};

const buildOutboundWhatsAppPayload = ({ toPhone, body = {} }) => {
  const to = normalizeWhatsAppPhone(toPhone);
  if (!to) throw createHttpError(400, 'Número de destino inválido');

  const directPayload = parseJsonInput(body?.payload, { expected: 'object', fieldLabel: 'payload' });
  if (directPayload) {
    const type = String(directPayload.type || '').trim().toLowerCase();
    if (!WHATSAPP_OUTBOUND_TYPES.has(type)) {
      throw createHttpError(400, 'payload.type no está soportado');
    }
    const payload = {
      ...directPayload,
      messaging_product: 'whatsapp',
      to,
      type
    };
    return {
      payload,
      messageType: type,
      previewText: getWhatsAppMessagePreviewFromPayload(payload)
    };
  }

  const type = String(body?.type || 'text').trim().toLowerCase();
  if (!WHATSAPP_OUTBOUND_TYPES.has(type)) {
    throw createHttpError(
      400,
      'Tipo de mensaje no soportado. Usa text, image, video, audio, document, location, contacts, interactive o template'
    );
  }

  const payload = {
    messaging_product: 'whatsapp',
    to,
    type
  };

  if (type === 'text') {
    const textBody = typeof body?.text === 'string'
      ? body.text
      : String(body?.text?.body || body?.body || '').trim();
    if (!textBody) throw createHttpError(400, 'El mensaje de texto no puede estar vacío');
    payload.text = {
      body: textBody,
      preview_url: parseOptionalBoolean(body?.preview_url ?? body?.previewUrl, false)
    };
  } else if (['image', 'video', 'audio', 'document'].includes(type)) {
    const mediaLink = String(body?.media_url || body?.mediaUrl || body?.url || '').trim();
    const mediaId = String(body?.media_id || body?.mediaId || body?.id || '').trim();
    if (!mediaLink && !mediaId) {
      throw createHttpError(400, `Para ${type} debes enviar media_url o media_id`);
    }
    payload[type] = {};
    if (mediaLink) payload[type].link = mediaLink;
    if (mediaId) payload[type].id = mediaId;
    const caption = String(body?.caption || '').trim();
    if (caption && (type === 'image' || type === 'video' || type === 'document')) {
      payload[type].caption = caption;
    }
    if (type === 'document') {
      const filename = String(body?.filename || '').trim();
      if (filename) payload.document.filename = filename;
    }
  } else if (type === 'location') {
    const location = parseJsonInput(body?.location, { expected: 'object', fieldLabel: 'location' }) || body;
    const latitude = Number(location?.latitude);
    const longitude = Number(location?.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      throw createHttpError(400, 'Ubicación inválida: latitude y longitude son requeridos');
    }
    payload.location = {
      latitude,
      longitude
    };
    const name = String(location?.name || '').trim();
    const address = String(location?.address || '').trim();
    if (name) payload.location.name = name;
    if (address) payload.location.address = address;
  } else if (type === 'contacts') {
    const contacts = parseJsonInput(body?.contacts, { expected: 'array', fieldLabel: 'contacts' })
      || (Array.isArray(body?.contact) ? body.contact : (body?.contact ? [body.contact] : null));
    if (!Array.isArray(contacts) || contacts.length === 0) {
      throw createHttpError(400, 'Debes enviar al menos un contacto en contacts');
    }
    payload.contacts = contacts;
  } else if (type === 'interactive') {
    const interactive = parseJsonInput(body?.interactive, { expected: 'object', fieldLabel: 'interactive' });
    if (!interactive || !String(interactive?.type || '').trim()) {
      throw createHttpError(400, 'interactive.type es requerido para mensajes interactivos');
    }
    payload.interactive = interactive;
  } else if (type === 'template') {
    const template = parseJsonInput(body?.template, { expected: 'object', fieldLabel: 'template' });
    if (template) {
      if (!String(template?.name || '').trim()) throw createHttpError(400, 'template.name es requerido');
      if (!String(template?.language?.code || '').trim()) throw createHttpError(400, 'template.language.code es requerido');
      payload.template = template;
    } else {
      const templateName = String(body?.template_name || body?.templateName || '').trim();
      const languageCode = String(body?.template_language_code || body?.templateLanguageCode || body?.language_code || 'es').trim();
      const components = parseJsonInput(
        body?.template_components ?? body?.templateComponents,
        { expected: 'array', fieldLabel: 'template_components' }
      ) || [];
      if (!templateName) throw createHttpError(400, 'template_name es requerido');
      payload.template = {
        name: templateName,
        language: { code: languageCode || 'es' }
      };
      if (components.length > 0) payload.template.components = components;
    }
  }

  return {
    payload,
    messageType: type,
    previewText: getWhatsAppMessagePreviewFromPayload(payload)
  };
};

const sendWhatsAppMessage = async ({ payload }) => {
  // En modo sandbox nunca se contacta la API real: el mensaje se registra
  // como simulado y ningún cliente recibe nada.
  if (isSandboxRequest()) {
    return {
      wa_message_id: `sandbox-${crypto.randomUUID()}`,
      raw_response: { sandbox: true, simulated: true }
    };
  }
  if (!WHATSAPP_ACCESS_TOKEN || !WHATSAPP_PHONE_NUMBER_ID) {
    throw createHttpError(500, 'Configuración de WhatsApp incompleta en el servidor');
  }
  if (!payload || typeof payload !== 'object') {
    throw createHttpError(400, 'Payload de WhatsApp inválido');
  }

  const url = `${WHATSAPP_API_BASE}/${WHATSAPP_GRAPH_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}/messages`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
  const responsePayload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = responsePayload?.error?.message || `WhatsApp API error ${response.status}`;
    throw createHttpError(response.status || 500, message);
  }
  const waMessageId = String(responsePayload?.messages?.[0]?.id || '').trim() || null;
  return {
    wa_message_id: waMessageId,
    raw_response: responsePayload
  };
};

const uploadMediaToWhatsApp = async ({ fileBuffer, mimeType = '', filename = '' }) => {
  if (isSandboxRequest()) {
    return { id: `sandbox-media-${crypto.randomUUID()}` };
  }
  if (!WHATSAPP_ACCESS_TOKEN || !WHATSAPP_PHONE_NUMBER_ID) {
    throw createHttpError(500, 'Configuración de WhatsApp incompleta en el servidor');
  }
  if (!fileBuffer || !Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
    throw createHttpError(400, 'Archivo inválido para subir a WhatsApp');
  }
  const safeMimeType = String(mimeType || '').trim() || 'application/octet-stream';
  const safeFilename = String(filename || '').trim() || 'archivo.bin';
  const formData = new FormData();
  formData.append('messaging_product', 'whatsapp');
  formData.append('type', safeMimeType);
  formData.append('file', new Blob([fileBuffer], { type: safeMimeType }), safeFilename);

  const url = `${WHATSAPP_API_BASE}/${WHATSAPP_GRAPH_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}/media`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`
    },
    body: formData
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload?.error?.message || `WhatsApp media upload error ${response.status}`;
    throw createHttpError(response.status || 500, message);
  }
  return payload;
};

const fetchWhatsAppMediaMeta = async (mediaId) => {
  if (isSandboxRequest()) {
    throw createHttpError(400, 'Media no disponible en modo sandbox (mensajes simulados)');
  }
  if (!WHATSAPP_ACCESS_TOKEN || !WHATSAPP_PHONE_NUMBER_ID) {
    throw createHttpError(500, 'Configuración de WhatsApp incompleta en el servidor');
  }
  const cleanMediaId = String(mediaId || '').trim();
  if (!cleanMediaId) throw createHttpError(400, 'media_id inválido');
  const url = `${WHATSAPP_API_BASE}/${WHATSAPP_GRAPH_VERSION}/${cleanMediaId}`;
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`
    }
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload?.error?.message || `WhatsApp media meta error ${response.status}`;
    throw createHttpError(response.status || 500, message);
  }
  return payload || {};
};

const fetchWhatsAppMediaBinary = async (mediaUrl) => {
  if (isSandboxRequest()) {
    throw createHttpError(400, 'Media no disponible en modo sandbox (mensajes simulados)');
  }
  if (!WHATSAPP_ACCESS_TOKEN) {
    throw createHttpError(500, 'Configuración de WhatsApp incompleta en el servidor');
  }
  const cleanUrl = String(mediaUrl || '').trim();
  if (!cleanUrl) throw createHttpError(400, 'URL de media inválida');
  const response = await fetch(cleanUrl, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`
    }
  });
  if (!response.ok) {
    throw createHttpError(response.status || 500, `No se pudo descargar media de WhatsApp (${response.status})`);
  }
  const arrayBuffer = await response.arrayBuffer();
  const bodyBuffer = Buffer.from(arrayBuffer);
  return {
    buffer: bodyBuffer,
    contentType: String(response.headers.get('content-type') || '').trim() || null,
    contentLength: response.headers.get('content-length')
  };
};

const verifyWhatsAppWebhookSignature = (req) => {
  if (!WHATSAPP_APP_SECRET) {
    // Fail closed: never trust an unsigned webhook in the absence of a secret.
    if (WHATSAPP_WEBHOOK_ALLOW_UNSIGNED) {
      if (!warnedUnsignedWebhook) {
        console.warn('[whatsapp] WHATSAPP_APP_SECRET unset and WHATSAPP_WEBHOOK_ALLOW_UNSIGNED=true: accepting UNSIGNED webhooks (dev only).');
        warnedUnsignedWebhook = true;
      }
      return true;
    }
    if (!warnedUnsignedWebhook) {
      console.warn('[whatsapp] WHATSAPP_APP_SECRET unset: rejecting inbound webhooks. Set the secret (or WHATSAPP_WEBHOOK_ALLOW_UNSIGNED=true for local dev).');
      warnedUnsignedWebhook = true;
    }
    return false;
  }
  const signatureHeader = String(req.headers['x-hub-signature-256'] || '').trim();
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  if (!req.rawBody) return false;
  const expectedHash = crypto
    .createHmac('sha256', WHATSAPP_APP_SECRET)
    .update(req.rawBody)
    .digest('hex');
  const expected = `sha256=${expectedHash}`;
  const sigBuffer = Buffer.from(signatureHeader);
  const expectedBuffer = Buffer.from(expected);
  if (sigBuffer.length !== expectedBuffer.length) return false;
  return crypto.timingSafeEqual(sigBuffer, expectedBuffer);
};

// Quién recibe clientes por reparto: vendedores y líder activos que Admin
// dejó «En reparto» (Admin -> Usuarios). Vale para WhatsApp y para el sitio.
const loadEligibleWhatsAppSalesUsers = async (client = null) => {
  const db = client || pool;
  const result = await db.query(
    `SELECT id, email, display_name, role, city
     FROM users
     WHERE is_active = TRUE
       AND in_round_robin = TRUE
       AND (
         LOWER(role) = 'ventas'
         OR LOWER(role) = 'ventas lider'
         OR (LOWER(second_role) = 'ventas' AND LOWER(role) <> 'admin')
       )
     ORDER BY id ASC`
  );
  return result.rows || [];
};

const assignConversationRoundRobin = async (client, conversationId, { reason = 'auto_round_robin', changedBy = null } = {}) => {
  const salesUsers = await loadEligibleWhatsAppSalesUsers(client);
  if (salesUsers.length === 0) return null;

  const lockRes = await client.query(
    `SELECT singleton_id, last_assigned_user_id
     FROM whatsapp_round_robin_state
     WHERE singleton_id = 1
     FOR UPDATE`
  );
  let lastAssigned = lockRes.rows[0]?.last_assigned_user_id
    ? Number(lockRes.rows[0].last_assigned_user_id)
    : null;
  const currentIndex = salesUsers.findIndex((row) => Number(row.id) === lastAssigned);
  const nextUser = currentIndex >= 0
    ? salesUsers[(currentIndex + 1) % salesUsers.length]
    : salesUsers[0];
  const nextUserId = Number(nextUser.id);

  const previousRes = await client.query(
    `SELECT assigned_user_id
     FROM whatsapp_conversations
     WHERE id = $1
     FOR UPDATE`,
    [conversationId]
  );
  if (previousRes.rowCount === 0) return null;
  const previousUserId = previousRes.rows[0]?.assigned_user_id ? Number(previousRes.rows[0].assigned_user_id) : null;

  await client.query(
    `UPDATE whatsapp_conversations
     SET assigned_user_id = $2,
         updated_at = NOW()
     WHERE id = $1`,
    [conversationId, nextUserId]
  );
  await client.query(
    `UPDATE whatsapp_round_robin_state
     SET last_assigned_user_id = $1,
         updated_at = NOW()
     WHERE singleton_id = 1`,
    [nextUserId]
  );
  await client.query(
    `INSERT INTO whatsapp_assignment_logs (
      conversation_id,
      previous_user_id,
      assigned_user_id,
      reason,
      changed_by
    ) VALUES ($1, $2, $3, $4, $5)`,
    [conversationId, previousUserId, nextUserId, reason, changedBy]
  );
  return nextUserId;
};

// Cartera routing: assign an unowned conversation to the rep who already
// attends this customer. Does NOT advance round-robin state, so distribution
// of genuinely new customers stays even. Returns the user id or null.
const assignConversationToCustomerOwner = async (client, conversationId, waPhone) => {
  try {
    const { findCustomerOwnerByPhone } = require('./customers');
    const cartera = await findCustomerOwnerByPhone(waPhone, client);
    if (!cartera?.owner_user_id) return null;

    // The owner must still be an eligible, active sales user.
    const eligible = await loadEligibleWhatsAppSalesUsers(client);
    if (!eligible.some((row) => Number(row.id) === cartera.owner_user_id)) return null;

    await client.query(
      `UPDATE whatsapp_conversations
       SET assigned_user_id = $2,
           updated_at = NOW()
       WHERE id = $1`,
      [conversationId, cartera.owner_user_id]
    );
    await client.query(
      `INSERT INTO whatsapp_assignment_logs (
        conversation_id, previous_user_id, assigned_user_id, reason, changed_by
      ) VALUES ($1, NULL, $2, 'auto_cartera_owner', NULL)`,
      [conversationId, cartera.owner_user_id]
    );
    return cartera.owner_user_id;
  } catch (err) {
    // Cartera lookup must never break message ingestion; fall back to RR.
    console.warn('Cartera assignment failed (fallback a round robin):', err.message);
    return null;
  }
};

// ─── Reparto automático al entrar un mensaje ────────────────────────────────
const isWhatsAppAutoAssignEnabled = async (client = null) => {
  const db = client || pool;
  const res = await db.query('SELECT enabled FROM feature_flags WHERE key = $1', [WHATSAPP_AUTO_ASSIGN_FLAG]);
  return res.rowCount > 0 && Boolean(res.rows[0].enabled);
};

// Conversación sin asignar que recibe un mensaje. Con el reparto apagado no
// se asigna a nadie ni se mueve el turno del round robin. Devuelve el id del
// vendedor asignado, o null si quedó sin asignar.
const autoAssignInboundConversation = async (client, conversationId, fromPhone, {
  isEnabled = isWhatsAppAutoAssignEnabled,
  assignToOwner = assignConversationToCustomerOwner,
  assignRoundRobin = assignConversationRoundRobin
} = {}) => {
  if (!(await isEnabled(client))) return null;
  // Cartera first: if this number belongs to a known customer with an
  // owning rep, assign the conversation straight to that rep WITHOUT
  // touching round-robin state — new-customer distribution stays even.
  const ownerAssigned = await assignToOwner(client, conversationId, fromPhone);
  if (ownerAssigned) return ownerAssigned;
  return assignRoundRobin(client, conversationId, { reason: 'auto_round_robin_inbound', changedBy: null });
};

// ─── Acceso a la bandeja por rol y fase ─────────────────────────────────────
const loadInboxFlags = async () => {
  const res = await pool.query(
    'SELECT key, enabled FROM feature_flags WHERE key = ANY($1::text[])',
    [[WHATSAPP_INBOX_FLAG_LIDER, WHATSAPP_INBOX_FLAG_VENTAS]]
  );
  const flags = { [WHATSAPP_INBOX_FLAG_LIDER]: false, [WHATSAPP_INBOX_FLAG_VENTAS]: false };
  for (const row of res.rows) flags[row.key] = Boolean(row.enabled);
  return flags;
};

// Devuelve { scope: 'all' | 'assigned', can_assign } o null si el rol no
// tiene acceso en la fase actual. Solo Admin ve todo, reparte y reasigna: el
// líder de ventas ya no tiene controles propios y entra como un vendedor más
// (solo sus chats asignados).
const resolveWhatsAppInboxAccess = async (user) => {
  const role = normalizeRole(user?.role || '');
  if (role === ROLE_KEYS.admin) return { scope: 'all', can_assign: true, role };
  const flags = await loadInboxFlags();
  if (role === ROLE_KEYS.ventasLider) {
    if (flags[WHATSAPP_INBOX_FLAG_LIDER] || flags[WHATSAPP_INBOX_FLAG_VENTAS]) {
      return { scope: 'assigned', can_assign: false, role };
    }
    return null;
  }
  if ((role === ROLE_KEYS.ventas || alsoSells(user)) && flags[WHATSAPP_INBOX_FLAG_VENTAS]) {
    return { scope: 'assigned', can_assign: false, role };
  }
  return null;
};

// Middleware de las rutas de la bandeja. Reemplaza al requireRole(['admin'])
// original: Admin siempre; líder y vendedores según los flags de fase. Para
// las rutas con :id de conversación (o de seguimiento), un vendedor solo
// alcanza lo que tiene asignado.
// Las respuestas rápidas son de todo el equipo: cambiarlas es solo de Admin.
const requireInboxAdmin = (req, res, next) => {
  if (req.inboxAccess?.role === ROLE_KEYS.admin) return next();
  return res.status(403).json({ error: 'Solo Admin puede cambiar las respuestas rápidas.' });
};

const requireWhatsAppInboxAccess = async (req, res, next) => {
  try {
    const access = await resolveWhatsAppInboxAccess(req.user);
    if (!access) {
      return res.status(403).json({ error: 'La bandeja de WhatsApp no está habilitada para tu rol todavía.' });
    }
    req.inboxAccess = access;
    if (access.scope === 'assigned' && req.params?.id) {
      const id = Number.parseInt(req.params.id, 10);
      const path = String(req.route?.path || req.path || '');
      if (Number.isInteger(id) && id > 0) {
        let owned = true;
        if (path.includes('/conversations/')) {
          const r = await pool.query('SELECT assigned_user_id FROM whatsapp_conversations WHERE id = $1', [id]);
          owned = r.rowCount > 0 && Number(r.rows[0].assigned_user_id) === Number(req.user.id);
        } else if (path.includes('/followups/')) {
          const r = await pool.query(
            `SELECT c.assigned_user_id FROM whatsapp_followup_tasks t
             JOIN whatsapp_conversations c ON c.id = t.conversation_id WHERE t.id = $1`,
            [id]
          );
          owned = r.rowCount > 0 && Number(r.rows[0].assigned_user_id) === Number(req.user.id);
        }
        if (!owned) return res.status(403).json({ error: 'Esta conversación no está asignada a ti.' });
      }
    }
    return next();
  } catch (err) {
    console.error('WhatsApp inbox access error:', err);
    return res.status(500).json({ error: 'No se pudo validar el acceso a la bandeja' });
  }
};

// ─── Coexistencia: contacto + conversación sin tocar asignación ni no-leídos ─
// Los ecos del teléfono y el historial no son "mensajes nuevos del cliente":
// no asignan por round-robin ni suman no-leídos; solo aseguran que la
// conversación exista y refrescan la vista previa si el mensaje es más nuevo.
const ensureConversationForPhone = async (client, phone, profileName = null) => {
  const contactRes = await client.query(
    `INSERT INTO whatsapp_contacts (wa_phone, profile_name, created_at, updated_at)
     VALUES ($1, $2, NOW(), NOW())
     ON CONFLICT (wa_phone) DO UPDATE
     SET profile_name = COALESCE(EXCLUDED.profile_name, whatsapp_contacts.profile_name),
         updated_at = NOW()
     RETURNING id`,
    [phone, profileName]
  );
  const contactId = Number(contactRes.rows[0].id);
  await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [contactId]);
  const convRes = await client.query(
    `INSERT INTO whatsapp_conversations (contact_id, status, unread_count, created_at, updated_at)
     VALUES ($1, 'open', 0, NOW(), NOW())
     ON CONFLICT (contact_id) DO UPDATE SET updated_at = NOW()
     RETURNING id, assigned_user_id`,
    [contactId]
  );
  return {
    conversationId: Number(convRes.rows[0].id),
    assignedUserId: convRes.rows[0].assigned_user_id ? Number(convRes.rows[0].assigned_user_id) : null
  };
};

// Inserta un mensaje si su wa_message_id no existe. Devuelve true si se insertó.
const insertMessageIfNew = async (client, {
  conversationId, waMessageId, direction, messageType, textBody, status, fromPhone, toPhone,
  rawPayload, createdAt, source, sentByUserId = null
}) => {
  if (waMessageId) {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1)::bigint)', [waMessageId]);
    const dup = await client.query('SELECT id FROM whatsapp_messages WHERE wa_message_id = $1 LIMIT 1', [waMessageId]);
    if (dup.rowCount > 0) return false;
  }
  await client.query(
    `INSERT INTO whatsapp_messages (
       conversation_id, wa_message_id, direction, message_type, text_body, status,
       from_phone, to_phone, raw_payload, source, sent_by_user_id, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, NOW())`,
    [conversationId, waMessageId || null, direction, messageType, textBody || null, status,
     fromPhone || null, toPhone || null, JSON.stringify(rawPayload || {}), source, sentByUserId, createdAt]
  );
  return true;
};

const touchConversationPreview = async (client, conversationId, textBody, createdAt) => {
  await client.query(
    `UPDATE whatsapp_conversations
     SET last_message_preview = CASE WHEN last_message_at IS NULL OR last_message_at <= $3 THEN $2 ELSE last_message_preview END,
         last_message_at = GREATEST(COALESCE(last_message_at, $3), $3),
         updated_at = NOW()
     WHERE id = $1`,
    [conversationId, textBody || null, createdAt]
  );
};

// Eco de lo que el equipo escribe desde la app del teléfono (campo
// smb_message_echoes). Se guarda como saliente con source = 'phone'.
const processWhatsAppMessageEchoes = async (echoes = []) => {
  if (!Array.isArray(echoes) || echoes.length === 0) return;
  for (const echo of echoes) {
    const toPhone = normalizeWhatsAppPhone(echo?.to || '');
    const waMessageId = String(echo?.id || '').trim();
    if (!toPhone) continue;
    const textBody = extractWhatsAppTextBody(echo);
    const messageType = String(echo?.type || 'text').trim() || 'text';
    const createdAt = Number.isFinite(Number(echo?.timestamp)) ? new Date(Number(echo.timestamp) * 1000) : new Date();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { conversationId } = await ensureConversationForPhone(client, toPhone, null);
      const inserted = await insertMessageIfNew(client, {
        conversationId, waMessageId, direction: 'outbound', messageType, textBody, status: 'sent',
        fromPhone: null, toPhone, rawPayload: echo, createdAt, source: 'phone'
      });
      if (inserted) await touchConversationPreview(client, conversationId, textBody, createdAt);
      await client.query('COMMIT');
      if (inserted) {
        notifyWhatsAppInboxRealtime('message_created', {
          conversation_id: conversationId, wa_message_id: waMessageId || null, direction: 'outbound', message_type: messageType
        });
        notifyWhatsAppInboxRealtime('conversation_updated', { conversation_id: conversationId, reason: 'phone_echo' });
      }
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch { /* ignore */ }
      console.error('WhatsApp echo error:', err);
    } finally {
      client.release();
    }
  }
};

// Sincronización inicial del historial (campo history) al conectar el número
// en coexistencia: hilos por cliente con sus mensajes. La dirección la marca
// history_context.from_me (o el remitente, si no viene). Nada de esto suma
// no-leídos ni dispara asignación: es pasado.
const processWhatsAppHistorySync = async (historyEntries = [], businessPhone = '') => {
  if (!Array.isArray(historyEntries) || historyEntries.length === 0) return;
  const ownPhone = normalizeWhatsAppPhone(businessPhone);
  let imported = 0;
  for (const entry of historyEntries) {
    const threads = Array.isArray(entry?.threads) ? entry.threads : [];
    for (const thread of threads) {
      const customerPhone = normalizeWhatsAppPhone(thread?.id || '');
      const messages = Array.isArray(thread?.messages) ? thread.messages : [];
      if (!customerPhone || messages.length === 0) continue;
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { conversationId } = await ensureConversationForPhone(client, customerPhone, null);
        for (const message of messages) {
          const fromPhone = normalizeWhatsAppPhone(message?.from || '');
          const fromMe = typeof message?.history_context?.from_me === 'boolean'
            ? message.history_context.from_me
            : (ownPhone ? fromPhone === ownPhone : fromPhone !== customerPhone);
          const createdAt = Number.isFinite(Number(message?.timestamp)) ? new Date(Number(message.timestamp) * 1000) : new Date();
          const inserted = await insertMessageIfNew(client, {
            conversationId,
            waMessageId: String(message?.id || '').trim(),
            direction: fromMe ? 'outbound' : 'inbound',
            messageType: String(message?.type || 'text').trim() || 'text',
            textBody: extractWhatsAppTextBody(message),
            status: fromMe ? (String(message?.history_context?.status || '').trim() || 'sent') : 'received',
            fromPhone: fromMe ? null : customerPhone,
            toPhone: fromMe ? customerPhone : null,
            rawPayload: message,
            createdAt,
            source: 'history'
          });
          if (inserted) {
            imported += 1;
            await touchConversationPreview(client, conversationId, extractWhatsAppTextBody(message), createdAt);
          }
        }
        await client.query('COMMIT');
        notifyWhatsAppInboxRealtime('conversation_updated', { conversation_id: conversationId, reason: 'history_sync' });
      } catch (err) {
        try { await client.query('ROLLBACK'); } catch { /* ignore */ }
        console.error('WhatsApp history sync error:', err);
      } finally {
        client.release();
      }
    }
  }
  if (imported > 0) console.log(`WhatsApp history sync: ${imported} mensajes importados`);
};

// Contactos guardados en la app del teléfono (campo smb_app_state_sync): el
// nombre que el equipo le puso al cliente vale más que el nombre de perfil.
const processWhatsAppAppStateSync = async (stateSync = []) => {
  if (!Array.isArray(stateSync) || stateSync.length === 0) return;
  for (const item of stateSync) {
    if (String(item?.type || '').trim() !== 'contact') continue;
    if (String(item?.action || 'add').trim() === 'remove') continue;
    const phone = normalizeWhatsAppPhone(item?.contact?.phone_number || '');
    const fullName = String(item?.contact?.full_name || item?.contact?.first_name || '').trim();
    if (!phone || !fullName) continue;
    try {
      await pool.query(
        `INSERT INTO whatsapp_contacts (wa_phone, profile_name, created_at, updated_at)
         VALUES ($1, $2, NOW(), NOW())
         ON CONFLICT (wa_phone) DO UPDATE SET profile_name = EXCLUDED.profile_name, updated_at = NOW()`,
        [phone, fullName]
      );
    } catch (err) {
      console.error('WhatsApp contact sync error:', err);
    }
  }
};

// Cuando el cliente toca «Sí, llámenme»: una tarea de devolver llamada para
// el vendedor asignado (una sola pendiente por conversación).
const createCallbackTaskIfMissing = async (client, conversationId, assignedUserId) => {
  const pending = await client.query(
    `SELECT id FROM whatsapp_followup_tasks
     WHERE conversation_id = $1 AND kind = 'callback' AND status = 'pending' LIMIT 1`,
    [conversationId]
  );
  if (pending.rowCount > 0) return false;
  await client.query(
    `INSERT INTO whatsapp_followup_tasks (conversation_id, assigned_user_id, note, due_at, status, kind, created_at, updated_at)
     VALUES ($1, $2, 'El cliente pidió que lo llamen: devolver llamada desde el WhatsApp de PCX', NOW() + INTERVAL '1 hour', 'pending', 'callback', NOW(), NOW())`,
    [conversationId, assignedUserId]
  );
  return true;
};

const processInboundWhatsAppMessage = async (message = {}, contactsByWaId = new Map()) => {
  const fromPhone = normalizeWhatsAppPhone(message.from || '');
  const waMessageId = String(message.id || '').trim();
  if (!fromPhone || !waMessageId) return;
  const profileName = String(contactsByWaId.get(fromPhone) || '').trim() || null;
  const textBody = extractWhatsAppTextBody(message);
  const messageType = String(message.type || 'text').trim() || 'text';
  const createdAt = Number.isFinite(Number(message.timestamp))
    ? new Date(Number(message.timestamp) * 1000)
    : new Date();
  const isCallbackYes = messageType === 'interactive'
    && String(message?.interactive?.button_reply?.id || '').trim() === WHATSAPP_CALLBACK_YES_ID;
  let broadcastPayload = null;
  let callbackCreated = false;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const contactRes = await client.query(
      `INSERT INTO whatsapp_contacts (wa_phone, profile_name, created_at, updated_at)
       VALUES ($1, $2, NOW(), NOW())
       ON CONFLICT (wa_phone) DO UPDATE
       SET profile_name = COALESCE(EXCLUDED.profile_name, whatsapp_contacts.profile_name),
           updated_at = NOW()
       RETURNING id`,
      [fromPhone, profileName]
    );
    const contactId = Number(contactRes.rows[0].id);

    await client.query(`SELECT pg_advisory_xact_lock($1::bigint)`, [contactId]);
    const existingConvRes = await client.query(
      `SELECT id, assigned_user_id
       FROM whatsapp_conversations
       WHERE contact_id = $1
       LIMIT 1`,
      [contactId]
    );

    let conversationId = null;
    let currentlyAssigned = null;
    if (existingConvRes.rowCount > 0) {
      const convUpdateRes = await client.query(
        `UPDATE whatsapp_conversations
         SET last_message_preview = $2,
             last_message_at = $3,
             status = 'open',
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, assigned_user_id`,
        [existingConvRes.rows[0].id, textBody || null, createdAt]
      );
      conversationId = Number(convUpdateRes.rows[0].id);
      currentlyAssigned = convUpdateRes.rows[0]?.assigned_user_id ? Number(convUpdateRes.rows[0].assigned_user_id) : null;
    } else {
      const convInsertRes = await client.query(
        `INSERT INTO whatsapp_conversations (
           contact_id,
           status,
           unread_count,
           last_message_preview,
           last_message_at,
           created_at,
           updated_at
         )
         VALUES ($1, 'open', 0, $2, $3, NOW(), NOW())
         RETURNING id, assigned_user_id`,
        [contactId, textBody || null, createdAt]
      );
      conversationId = Number(convInsertRes.rows[0].id);
      currentlyAssigned = convInsertRes.rows[0]?.assigned_user_id ? Number(convInsertRes.rows[0].assigned_user_id) : null;
    }

    let messageInserted = false;
    if (waMessageId) {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1)::bigint)`, [waMessageId]);
      const existingMessageRes = await client.query(
        `SELECT id
         FROM whatsapp_messages
         WHERE wa_message_id = $1
         LIMIT 1`,
        [waMessageId]
      );
      if (existingMessageRes.rowCount === 0) {
        await client.query(
          `INSERT INTO whatsapp_messages (
             conversation_id,
             wa_message_id,
             direction,
             message_type,
             text_body,
             status,
             from_phone,
             to_phone,
             raw_payload,
             created_at,
             updated_at
           )
           VALUES ($1, $2, 'inbound', $3, $4, 'received', $5, NULL, $6::jsonb, $7, NOW())`,
          [conversationId, waMessageId, messageType, textBody || null, fromPhone, JSON.stringify(message), createdAt]
        );
        messageInserted = true;
      }
    } else {
      await client.query(
        `INSERT INTO whatsapp_messages (
           conversation_id,
           wa_message_id,
           direction,
           message_type,
           text_body,
           status,
           from_phone,
           to_phone,
           raw_payload,
           created_at,
           updated_at
         )
         VALUES ($1, NULL, 'inbound', $2, $3, 'received', $4, NULL, $5::jsonb, $6, NOW())`,
        [conversationId, messageType, textBody || null, fromPhone, JSON.stringify(message), createdAt]
      );
      messageInserted = true;
    }

    if (messageInserted) {
      await client.query(
        `UPDATE whatsapp_conversations
         SET unread_count = COALESCE(unread_count, 0) + 1,
             last_message_preview = $2,
             last_message_at = $3,
             status = 'open',
             updated_at = NOW()
         WHERE id = $1`,
        [conversationId, textBody || null, createdAt]
      );
      if (!currentlyAssigned) {
        await autoAssignInboundConversation(client, conversationId, fromPhone);
      }
      // El número que escribe confirma sus pedidos del sitio (ver sitePhoneCheck).
      await client.query('SAVEPOINT site_phone');
      try {
        await require('./sitePhoneCheck').confirmSitePhoneFromWhatsApp(client, { fromPhone, text: textBody, conversationId });
        await client.query('RELEASE SAVEPOINT site_phone');
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT site_phone');
        console.warn('No se pudo confirmar el celular del pedido del sitio:', err.message);
      }
      if (isCallbackYes) {
        const assignedRes = await client.query('SELECT assigned_user_id FROM whatsapp_conversations WHERE id = $1', [conversationId]);
        const assignedNow = assignedRes.rows[0]?.assigned_user_id ? Number(assignedRes.rows[0].assigned_user_id) : null;
        callbackCreated = await createCallbackTaskIfMissing(client, conversationId, assignedNow);
      }
      broadcastPayload = {
        conversation_id: conversationId,
        wa_message_id: waMessageId || null,
        direction: 'inbound',
        message_type: messageType
      };
    }

    await client.query('COMMIT');
    if (broadcastPayload) {
      notifyWhatsAppInboxRealtime('message_created', broadcastPayload);
      notifyWhatsAppInboxRealtime('conversation_updated', {
        conversation_id: conversationId,
        reason: callbackCreated ? 'callback_requested' : 'inbound_message'
      });
      notifyWhatsAppInboxRealtime('kpi_updated', {
        reason: 'inbound_message'
      });
      // Aviso al teléfono de quien atiende (o a Admin si nadie atiende). No
      // se espera: un aviso lento o caído no frena la entrada del mensaje.
      require('./push').notifyInboundWhatsApp({ conversationId, contactName: profileName, preview: textBody }).catch(() => {});
    }
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      console.error('WhatsApp inbound rollback error:', rollbackErr);
    }
    throw err;
  } finally {
    client.release();
  }
};

const processWhatsAppStatusUpdates = async (statuses = []) => {
  if (!Array.isArray(statuses) || statuses.length === 0) return;
  for (const statusEntry of statuses) {
    const waMessageId = String(statusEntry?.id || '').trim();
    if (!waMessageId) continue;
    const statusText = String(statusEntry?.status || '').trim() || null;
    const timestamp = Number.isFinite(Number(statusEntry?.timestamp))
      ? new Date(Number(statusEntry.timestamp) * 1000)
      : new Date();
    const updateRes = await pool.query(
      `UPDATE whatsapp_messages
       SET status = COALESCE($2, status),
           updated_at = $3
       WHERE wa_message_id = $1
       RETURNING conversation_id, wa_message_id, status`,
      [waMessageId, statusText, timestamp]
    );
    for (const row of (updateRes.rows || [])) {
      notifyWhatsAppInboxRealtime('message_status', {
        conversation_id: Number(row.conversation_id),
        wa_message_id: String(row.wa_message_id || '').trim() || waMessageId,
        status: String(row.status || statusText || '').trim() || null
      });
    }
    if (updateRes.rowCount > 0) {
      notifyWhatsAppInboxRealtime('kpi_updated', {
        reason: 'message_status'
      });
    }
  }
};

module.exports = {
  WHATSAPP_ACCESS_TOKEN,
  WHATSAPP_API_BASE,
  WHATSAPP_APP_SECRET,
  WHATSAPP_CALLBACK_NO_ID,
  WHATSAPP_CALLBACK_YES_ID,
  WHATSAPP_INBOX_FLAG_LIDER,
  WHATSAPP_INBOX_FLAG_VENTAS,
  processWhatsAppAppStateSync,
  processWhatsAppHistorySync,
  processWhatsAppMessageEchoes,
  requireInboxAdmin,
  requireWhatsAppInboxAccess,
  resolveWhatsAppInboxAccess,
  WHATSAPP_FOLLOWUP_STATUSES,
  WHATSAPP_GRAPH_VERSION,
  WHATSAPP_MEDIA_UPLOAD_MAX_BYTES,
  WHATSAPP_OUTBOUND_TYPES,
  WHATSAPP_PHONE_NUMBER_ID,
  WHATSAPP_PIPELINE_STAGES,
  WHATSAPP_VERIFY_TOKEN,
  WHATSAPP_AUTO_ASSIGN_FLAG,
  assignConversationRoundRobin,
  autoAssignInboundConversation,
  isWhatsAppAutoAssignEnabled,
  authenticateWhatsAppWsClient,
  buildOutboundWhatsAppPayload,
  extractWhatsAppTextBody,
  ensureConversationForPhone,
  notifyWhatsAppUsers,
  fetchWhatsAppMediaBinary,
  fetchWhatsAppMediaMeta,
  getWhatsAppMessagePreviewFromPayload,
  guessWhatsAppMessageTypeFromMime,
  initWhatsAppInboxWebSocketGateway,
  loadEligibleWhatsAppSalesUsers,
  normalizeWhatsAppFollowupStatus,
  normalizeWhatsAppPhone,
  normalizeWhatsAppPipelineStage,
  notifyWhatsAppInboxRealtime,
  processInboundWhatsAppMessage,
  processWhatsAppStatusUpdates,
  resolveWebSocketToken,
  sendWhatsAppMessage,
  uploadMediaToWhatsApp,
  verifyWhatsAppWebhookSignature,
  whatsappMediaUpload,
  whatsappWsClients,
  whatsappWsGatewayReady,
  whatsappWsServer
};
