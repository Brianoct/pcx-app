// Notas de voz desde la bandeja.
// WhatsApp acepta audio en OGG con códec Opus, pero Chrome graba ese mismo
// audio dentro de un archivo WebM, que WhatsApp rechaza. Aquí se pasa el audio
// de un envase al otro sin volver a codificarlo: no pierde calidad ni tarda.

// ── Lectura del WebM ────────────────────────────────────────────────────────
const MASTER_IDS = new Set([0x18538067, 0x1654ae6b, 0xae, 0x1f43b675, 0xa0]); // Segment, Tracks, TrackEntry, Cluster, BlockGroup
const ID_CODEC = 0x86;
const ID_CODEC_PRIVATE = 0x63a2;
const ID_SIMPLE_BLOCK = 0xa3;
const ID_BLOCK = 0xa1;

const readId = (bytes, pos) => {
  const first = bytes[pos];
  if (first === undefined || first === 0) return null;
  let length = 1;
  while (length <= 4 && !(first & (0x80 >> (length - 1)))) length += 1;
  if (length > 4 || pos + length > bytes.length) return null;
  let id = 0;
  for (let i = 0; i < length; i += 1) id = id * 256 + bytes[pos + i];
  return { id, length };
};
const readSize = (bytes, pos) => {
  const first = bytes[pos];
  if (first === undefined || first === 0) return null;
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length += 1;
  if (length > 8 || pos + length > bytes.length) return null;
  let value = first & (0xff >> length);
  let unknown = value === (0xff >> length);
  for (let i = 1; i < length; i += 1) {
    if (bytes[pos + i] !== 0xff) unknown = false;
    value = value * 256 + bytes[pos + i];
  }
  return { value, length, unknown };
};

// Cabecera Opus y paquetes de audio, en orden.
export const readWebmOpus = (bytes) => {
  let pos = 0;
  let head = null;
  let codec = '';
  const packets = [];
  while (pos < bytes.length) {
    const id = readId(bytes, pos);
    if (!id) break;
    const size = readSize(bytes, pos + id.length);
    if (!size) break;
    const start = pos + id.length + size.length;
    // En un contenedor se entra; lo demás se lee o se salta. Chrome graba los
    // contenedores sin tamaño (aún no sabe cuánto durará), por eso no se usa.
    if (MASTER_IDS.has(id.id)) { pos = start; continue; }
    if (size.unknown) break;
    const end = Math.min(start + size.value, bytes.length);
    if (id.id === ID_CODEC) codec = String.fromCharCode(...bytes.subarray(start, end));
    else if (id.id === ID_CODEC_PRIVATE) head = bytes.subarray(start, end);
    else if (id.id === ID_SIMPLE_BLOCK || id.id === ID_BLOCK) {
      const track = readSize(bytes, start);
      if (track) {
        const flags = bytes[start + track.length + 2];
        if (flags & 0x06) throw new Error('El audio grabado usa un formato que no se puede convertir.');
        const data = bytes.subarray(start + track.length + 3, end);
        if (data.length > 0) packets.push(data);
      }
    }
    pos = end;
  }
  if (codec !== 'A_OPUS' || !head || String.fromCharCode(...head.subarray(0, 8)) !== 'OpusHead') {
    throw new Error('La grabación no es audio Opus.');
  }
  if (packets.length === 0) throw new Error('La grabación quedó vacía.');
  return { head, packets };
};

// Duración de un paquete Opus en muestras de 48 kHz (lo dice su primer byte).
export const opusPacketSamples = (packet) => {
  const toc = packet[0];
  const config = toc >> 3;
  let frame;
  if (config < 12) frame = [480, 960, 1920, 2880][config & 3];
  else if (config < 16) frame = [480, 960][config & 1];
  else frame = [120, 240, 480, 960][config & 3];
  const code = toc & 3;
  const frames = code === 0 ? 1 : code === 3 ? (packet[1] & 0x3f) : 2;
  return frame * frames;
};

// ── Escritura del OGG ───────────────────────────────────────────────────────
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let r = i << 24;
    for (let j = 0; j < 8; j += 1) r = (r & 0x80000000) ? ((r << 1) ^ 0x04c11db7) : (r << 1);
    table[i] = r >>> 0;
  }
  return table;
})();
const oggCrc = (bytes) => {
  let crc = 0;
  for (let i = 0; i < bytes.length; i += 1) crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ bytes[i]) & 0xff]) >>> 0;
  return crc;
};

const oggPage = ({ packets, granule, serial, sequence, flags }) => {
  const lacing = [];
  packets.forEach((packet) => {
    let left = packet.length;
    while (left >= 255) { lacing.push(255); left -= 255; }
    lacing.push(left);
  });
  const bodyLength = packets.reduce((sum, packet) => sum + packet.length, 0);
  const page = new Uint8Array(27 + lacing.length + bodyLength);
  const view = new DataView(page.buffer);
  page.set([0x4f, 0x67, 0x67, 0x53], 0); // "OggS"
  page[5] = flags;
  view.setUint32(6, granule >>> 0, true);
  view.setUint32(10, Math.floor(granule / 4294967296), true);
  view.setUint32(14, serial, true);
  view.setUint32(18, sequence, true);
  page[26] = lacing.length;
  page.set(lacing, 27);
  let offset = 27 + lacing.length;
  packets.forEach((packet) => { page.set(packet, offset); offset += packet.length; });
  view.setUint32(22, oggCrc(page), true);
  return page;
};

const PACKETS_PER_PAGE = 50; // cerca de un segundo de audio por página
const lacingCount = (packet) => Math.floor(packet.length / 255) + 1;

export const buildOggOpus = ({ head, packets }, serial = 0x50435801) => {
  const vendor = [...'PCX'].map((char) => char.charCodeAt(0));
  const tags = new Uint8Array(8 + 4 + vendor.length + 4);
  tags.set([...'OpusTags'].map((char) => char.charCodeAt(0)), 0);
  new DataView(tags.buffer).setUint32(8, vendor.length, true);
  tags.set(vendor, 12);

  const pages = [
    oggPage({ packets: [head], granule: 0, serial, sequence: 0, flags: 0x02 }),
    oggPage({ packets: [tags], granule: 0, serial, sequence: 1, flags: 0 })
  ];
  let granule = 0;
  let sequence = 2;
  let index = 0;
  while (index < packets.length) {
    const group = [];
    let segments = 0;
    while (index < packets.length && group.length < PACKETS_PER_PAGE && segments + lacingCount(packets[index]) <= 255) {
      segments += lacingCount(packets[index]);
      granule += opusPacketSamples(packets[index]);
      group.push(packets[index]);
      index += 1;
    }
    if (group.length === 0) throw new Error('El audio grabado tiene un paquete demasiado grande.');
    pages.push(oggPage({ packets: group, granule, serial, sequence, flags: index >= packets.length ? 0x04 : 0 }));
    sequence += 1;
  }
  const out = new Uint8Array(pages.reduce((sum, page) => sum + page.length, 0));
  let offset = 0;
  pages.forEach((page) => { out.set(page, offset); offset += page.length; });
  return { bytes: out, seconds: granule / 48000 };
};

export const webmOpusToOgg = (bytes) => buildOggOpus(readWebmOpus(bytes));

// ── Grabación ───────────────────────────────────────────────────────────────
export const MAX_VOICE_SECONDS = 300;
// En orden de preferencia: lo que WhatsApp acepta tal cual, y luego WebM (se convierte).
const RECORDER_TYPES = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/mp4'];

export const pickRecorderType = (isSupported = (type) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) =>
  RECORDER_TYPES.find((type) => { try { return isSupported(type); } catch { return false; } }) || '';

export const voiceSupported = () => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)
  && typeof MediaRecorder !== 'undefined' && Boolean(pickRecorderType());

export const clockLabel = (seconds = 0) => {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

// Deja la grabación lista para WhatsApp: { bytes, type, filename }.
export const prepareVoiceNote = (bytes, recordedType = '') => {
  const type = String(recordedType || '').toLowerCase();
  if (type.startsWith('audio/webm')) return { bytes: webmOpusToOgg(bytes).bytes, type: 'audio/ogg', filename: 'nota-de-voz.ogg' };
  if (type.startsWith('audio/ogg')) return { bytes, type: 'audio/ogg', filename: 'nota-de-voz.ogg' };
  if (type.startsWith('audio/mp4')) return { bytes, type: 'audio/mp4', filename: 'nota-de-voz.m4a' };
  throw new Error('Este navegador graba en un formato que WhatsApp no acepta.');
};
