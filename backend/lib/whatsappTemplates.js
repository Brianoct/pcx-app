// Plantillas aprobadas de WhatsApp.
// Fuera de la ventana de 24 horas (o para escribirle primero a un cliente),
// WhatsApp solo deja enviar mensajes con una plantilla aprobada por Meta. Las
// plantillas se crean y aprueban en el WhatsApp Manager de Meta; aquí se leen
// y se rellenan sus datos variables.
const { createHttpError } = require('./util');
const { isSandboxRequest } = require('./requestContext');

const API_BASE = String(process.env.WHATSAPP_API_BASE || 'https://graph.facebook.com').trim();
const GRAPH_VERSION = String(process.env.WHATSAPP_GRAPH_VERSION || 'v20.0').trim();
const CACHE_MS = 10 * 60 * 1000;
const MAX_VALUE_LENGTH = 300;

const VARIABLE_RE = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;
const variablesIn = (text = '') => {
  const seen = [];
  String(text || '').replace(VARIABLE_RE, (_all, key) => { if (!seen.includes(key)) seen.push(key); return ''; });
  return seen;
};
const fill = (text = '', values = {}) => String(text || '').replace(VARIABLE_RE, (_all, key) => String(values[key] ?? ''));
const component = (template, type) => (Array.isArray(template?.components) ? template.components : [])
  .find((part) => String(part?.type || '').toUpperCase() === type) || null;

// Lo que la pantalla necesita de una plantilla: su texto y qué datos pide.
// `supported: false` cuando usa algo que esta bandeja todavía no rellena
// (encabezado con foto o archivo, botones con datos variables).
const describeTemplate = (template = {}) => {
  const header = component(template, 'HEADER');
  const body = component(template, 'BODY');
  const footer = component(template, 'FOOTER');
  const buttons = component(template, 'BUTTONS');
  const headerFormat = String(header?.format || '').toUpperCase();
  const headerText = header && (headerFormat === 'TEXT' || !headerFormat) ? String(header.text || '') : '';
  const dynamicButtons = (Array.isArray(buttons?.buttons) ? buttons.buttons : [])
    .some((button) => variablesIn(`${button?.url || ''} ${button?.text || ''}`).length > 0 || String(button?.type || '').toUpperCase() === 'COPY_CODE');
  let reason = '';
  if (!body?.text) reason = 'No tiene texto.';
  else if (header && headerFormat && headerFormat !== 'TEXT') reason = 'Lleva una foto o un archivo en el encabezado.';
  else if (dynamicButtons) reason = 'Tiene botones con datos variables.';
  return {
    key: `${template.name}:${template.language}`,
    name: String(template.name || ''),
    language: String(template.language || ''),
    category: String(template.category || '').toUpperCase(),
    header: headerText,
    body: String(body?.text || ''),
    footer: String(footer?.text || ''),
    buttons: (Array.isArray(buttons?.buttons) ? buttons.buttons : []).map((button) => String(button?.text || '')).filter(Boolean),
    variables: { header: variablesIn(headerText), body: variablesIn(body?.text || '') },
    supported: !reason,
    unsupported_reason: reason
  };
};

// Arma el envío: la plantilla con sus datos, y el texto tal como lo leerá el
// cliente (para guardarlo en la conversación).
const buildTemplateSend = (template = {}, values = {}) => {
  const info = describeTemplate(template);
  if (!info.supported) throw createHttpError(400, `Esta plantilla no se puede enviar desde aquí. ${info.unsupported_reason}`);
  const clean = (group) => {
    const given = values && typeof values[group] === 'object' && values[group] ? values[group] : {};
    const out = {};
    info.variables[group].forEach((key) => {
      const value = String(given[key] ?? '').replace(/\s+/g, ' ').trim();
      if (!value) throw createHttpError(400, 'Completa todos los datos de la plantilla.');
      if (value.length > MAX_VALUE_LENGTH) throw createHttpError(400, `Cada dato de la plantilla admite hasta ${MAX_VALUE_LENGTH} caracteres.`);
      out[key] = value;
    });
    return out;
  };
  const headerValues = clean('header');
  const bodyValues = clean('body');
  const parameters = (keys, filled) => keys.map((key) => (
    /^\d+$/.test(key) ? { type: 'text', text: filled[key] } : { type: 'text', parameter_name: key, text: filled[key] }
  ));
  const components = [];
  if (info.variables.header.length > 0) components.push({ type: 'header', parameters: parameters(info.variables.header, headerValues) });
  if (info.variables.body.length > 0) components.push({ type: 'body', parameters: parameters(info.variables.body, bodyValues) });
  const text = [fill(info.header, headerValues), fill(info.body, bodyValues), info.footer].filter(Boolean).join('\n\n');
  return {
    template: { name: info.name, language: { code: info.language }, ...(components.length > 0 ? { components } : {}) },
    text
  };
};

const SANDBOX_TEMPLATES = [
  { name: 'ejemplo_seguimiento', language: 'es', category: 'UTILITY', status: 'APPROVED', components: [{ type: 'BODY', text: 'Hola {{1}}, te escribimos de PCX por tu cotización. ¿Seguimos con tu pedido?' }] },
  { name: 'ejemplo_saludo', language: 'es', category: 'UTILITY', status: 'APPROVED', components: [{ type: 'BODY', text: 'Hola, te escribimos de PCX. ¿En qué te podemos ayudar?' }] }
];

let cache = { at: 0, templates: null };
const clearTemplateCache = () => { cache = { at: 0, templates: null }; };

// Plantillas aprobadas de la cuenta, tal como las entrega Meta. Guarda el
// resultado diez minutos para no consultar a Meta en cada apertura.
const loadApprovedTemplates = async ({ fetchImpl = fetch, now = Date.now(), env = process.env } = {}) => {
  // Modo sandbox (capacitación): plantillas de ejemplo, sin consultar a Meta.
  if (isSandboxRequest()) return { configured: true, templates: SANDBOX_TEMPLATES };
  const accountId = String(env.WHATSAPP_BUSINESS_ACCOUNT_ID || '').trim();
  const token = String(env.WHATSAPP_ACCESS_TOKEN || env.WHATSAPP_TOKEN || '').trim();
  if (!accountId || !token) return { configured: false, templates: [] };
  if (cache.templates && now - cache.at < CACHE_MS) return { configured: true, templates: cache.templates };
  const templates = [];
  let url = `${API_BASE}/${GRAPH_VERSION}/${encodeURIComponent(accountId)}/message_templates?status=APPROVED&limit=100&fields=name,language,category,status,components`;
  for (let page = 0; url && page < 5; page += 1) {
    const response = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` } });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw createHttpError(502, payload?.error?.message || 'Meta no entregó las plantillas.');
    (Array.isArray(payload?.data) ? payload.data : [])
      .filter((item) => String(item?.status || 'APPROVED').toUpperCase() === 'APPROVED')
      .forEach((item) => templates.push(item));
    url = payload?.paging?.next || '';
  }
  cache = { at: now, templates };
  return { configured: true, templates };
};

const findTemplate = (templates = [], key = '') => templates.find((item) => `${item.name}:${item.language}` === String(key)) || null;

module.exports = { buildTemplateSend, clearTemplateCache, describeTemplate, findTemplate, loadApprovedTemplates, variablesIn };
