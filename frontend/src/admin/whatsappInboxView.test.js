import { describe, expect, it } from 'vitest';
import {
  activeReplies, avatarColor, fillQuickReply, matchReplies, slashQuery, bubbleText, dayLabel, filterConversations, initialsOf, listTimeLabel, mediaTypeForFile,
  fillTemplate, senderLabel, templatePreview, templateReady, tickFor, timeLabel, unreadTotal, withDayDividers
} from './whatsappInboxView';

// Lunes 4 de enero de 2027, 15:00 en Bolivia (19:00 UTC).
const NOW = Date.parse('2027-01-04T19:00:00Z');

describe('bandeja de WhatsApp: horas y días (hora de Bolivia)', () => {
  it('hora del mensaje en 24 horas', () => {
    expect(timeLabel('2027-01-04T13:05:00Z')).toBe('09:05');
    expect(timeLabel('nada')).toBe('');
  });
  it('separador: Hoy, Ayer, día de la semana y fecha', () => {
    expect(dayLabel('2027-01-04T13:00:00Z', NOW)).toBe('Hoy');
    // 02:00 UTC del lunes todavía es domingo en Bolivia.
    expect(dayLabel('2027-01-04T02:00:00Z', NOW)).toBe('Ayer');
    expect(dayLabel('2026-12-31T15:00:00Z', NOW)).toBe('Jueves');
    expect(dayLabel('2026-12-01T15:00:00Z', NOW)).toMatch(/1 de diciembre de 2026/);
  });
  it('lista: hora si es hoy, Ayer o fecha corta', () => {
    expect(listTimeLabel('2027-01-04T13:05:00Z', NOW)).toBe('09:05');
    expect(listTimeLabel('2027-01-03T13:05:00Z', NOW)).toBe('Ayer');
    expect(listTimeLabel('2026-12-01T15:00:00Z', NOW)).toMatch(/0?1\/12\/26/);
    expect(listTimeLabel(null, NOW)).toBe('');
  });
  it('pone un separador antes del primer mensaje de cada día', () => {
    const rows = withDayDividers([
      { id: 1, created_at: '2027-01-03T15:00:00Z' }, { id: 2, created_at: '2027-01-03T16:00:00Z' }, { id: 3, created_at: '2027-01-04T13:00:00Z' }
    ], NOW);
    expect(rows.map((row) => (row.divider ? row.label : row.message.id))).toEqual(['Ayer', 1, 2, 'Hoy', 3]);
  });
});

describe('bandeja de WhatsApp: burbujas y lista', () => {
  it('iniciales y color estable', () => {
    expect(initialsOf('marco rojas')).toBe('MR');
    expect(initialsOf('Ferretería')).toBe('F');
    expect(initialsOf('', '+591 700-00041')).toBe('41');
    expect(initialsOf('🙂', '')).toBe('?');
    expect(avatarColor('59170000041')).toBe(avatarColor('59170000041'));
    expect(avatarColor('x')).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('palomitas según el estado', () => {
    expect(tickFor({ direction: 'inbound', status: 'received' })).toBe(null);
    expect(tickFor({ direction: 'outbound', status: 'sent' }).kind).toBe('sent');
    expect(tickFor({ direction: 'outbound', status: 'delivered' }).kind).toBe('delivered');
    expect(tickFor({ direction: 'outbound', status: 'read' }).kind).toBe('read');
    expect(tickFor({ direction: 'outbound', status: 'failed' }).kind).toBe('failed');
    expect(tickFor({ direction: 'outbound', status: null }).kind).toBe('sent');
  });
  it('quién envió un mensaje nuestro', () => {
    expect(senderLabel({ direction: 'inbound' })).toBe('');
    expect(senderLabel({ direction: 'outbound', source: 'phone' })).toBe('Desde el teléfono');
    expect(senderLabel({ direction: 'outbound', source: 'panel', sent_by_name: 'Carmen' })).toBe('Carmen');
    expect(senderLabel({ direction: 'outbound', source: 'history' })).toBe('');
  });
  it('texto de la burbuja sin repetir el adjunto', () => {
    expect(bubbleText({ message_type: 'text', text_body: 'Hola' })).toBe('Hola');
    expect(bubbleText({ message_type: 'image', text_body: '[Imagen]' })).toBe('');
    expect(bubbleText({ message_type: 'image', text_body: 'Mi pared' })).toBe('Mi pared');
    expect(bubbleText({ message_type: 'sticker', text_body: '' })).toBe('Sticker');
    expect(bubbleText({ message_type: 'unsupported', text_body: '[unsupported]' })).toBe('Mensaje no compatible con esta bandeja');
    expect(bubbleText({ message_type: 'raro', text_body: '' })).toBe('Mensaje');
  });
  it('tipo de WhatsApp para un adjunto', () => {
    expect(mediaTypeForFile({ type: 'image/jpeg' })).toBe('image');
    expect(mediaTypeForFile({ type: 'image/webp' })).toBe('document');
    expect(mediaTypeForFile({ type: 'application/pdf' })).toBe('document');
    expect(mediaTypeForFile({ type: 'video/mp4' })).toBe('video');
    expect(mediaTypeForFile({ type: 'audio/ogg' })).toBe('audio');
  });
  it('filtros y cantidad de chats sin leer', () => {
    const list = [{ id: 1, unread_count: 2, assigned_user_id: 5 }, { id: 2, unread_count: 0, assigned_user_id: null }, { id: 3, unread_count: 1, assigned_user_id: null }];
    expect(filterConversations(list, 'unread').map((c) => c.id)).toEqual([1, 3]);
    expect(filterConversations(list, 'unassigned').map((c) => c.id)).toEqual([2, 3]);
    expect(filterConversations(list, 'all')).toHaveLength(3);
    expect(unreadTotal(list)).toBe(2);
  });
});

describe('bandeja de WhatsApp: plantillas', () => {
  const template = { supported: true, header: 'Cotización {{1}}', body: 'Hola {{1}}, vence el {{2}}.', footer: 'PCX', variables: { header: ['1'], body: ['1', '2'] } };
  it('vista previa con los datos escritos y huecos en lo que falta', () => {
    expect(fillTemplate('Hola {{ nombre }}', { nombre: 'Ana' })).toBe('Hola Ana');
    expect(templatePreview(template, { header: { 1: '1745' }, body: { 1: 'Marco' } })).toBe('Cotización 1745\n\nHola Marco, vence el ___.\n\nPCX');
  });
  it('lista para enviar solo con todos los datos y si la bandeja la admite', () => {
    expect(templateReady(template, { header: { 1: '1745' }, body: { 1: 'Marco', 2: ' ' } })).toBe(false);
    expect(templateReady(template, { header: { 1: '1745' }, body: { 1: 'Marco', 2: '5 de enero' } })).toBe(true);
    expect(templateReady({ ...template, supported: false }, { header: { 1: 'x' }, body: { 1: 'x', 2: 'x' } })).toBe(false);
    expect(templateReady({ supported: true, variables: { header: [], body: [] } }, {})).toBe(true);
    expect(templateReady(null, {})).toBe(false);
  });

  it('«Por responder»: el último mensaje es del cliente', () => {
    const list = [
      { id: 1, last_inbound_at: '2026-12-29T10:00:00Z', last_outbound_at: null },
      { id: 2, last_inbound_at: '2026-12-29T10:00:00Z', last_outbound_at: '2026-12-29T10:05:00Z' },
      { id: 3, last_inbound_at: '2026-12-29T10:10:00Z', last_outbound_at: '2026-12-29T10:05:00Z' },
      { id: 4, last_inbound_at: null, last_outbound_at: '2026-12-29T10:05:00Z' }
    ];
    expect(filterConversations(list, 'waiting').map((c) => c.id)).toEqual([1, 3]);
  });

  it('respuestas rápidas: nombre del cliente, búsqueda y «/»', () => {
    expect(fillQuickReply('Hola {nombre}, gracias', 'Ana Prueba')).toBe('Hola Ana, gracias');
    expect(fillQuickReply('Hola {nombre}, gracias', '')).toBe('Hola, gracias');
    expect(fillQuickReply('Hola {Nombre}', '🔥 70000041')).toBe('Hola');
    expect(fillQuickReply('Hola {nombre}', '$& Ana')).toBe('Hola Ana');
    const list = activeReplies([
      { id: 1, title: 'Dirección', body_text: 'Aceptamos pago en tienda', is_active: true, reply_type: 'text' },
      { id: 2, title: 'Cómo pagar', body_text: 'Con QR', is_active: true, reply_type: 'text' },
      { id: 3, title: 'Vieja', body_text: 'x', is_active: false, reply_type: 'text' }
    ]);
    expect(matchReplies(list).map((r) => r.id)).toEqual([1, 2]);
    expect(matchReplies(list, 'pag').map((r) => r.id)).toEqual([2, 1]);
    expect(matchReplies(list, 'direccion').map((r) => r.id)).toEqual([1]);
    expect(['/pago', '/', 'hola /pago', '/a/b', 'hola'].map(slashQuery)).toEqual(['pago', '', null, null, null]);
  });
});
