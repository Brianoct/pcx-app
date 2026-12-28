import { describe, expect, it } from 'vitest';
import { buildOggOpus, clockLabel, opusPacketSamples, pickRecorderType, prepareVoiceNote, readWebmOpus, webmOpusToOgg } from './voiceNote';

// WebM mínimo armado a mano, como lo graba Chrome: contenedores sin tamaño.
const UNKNOWN = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
const size = (n) => (n < 127 ? [0x80 | n] : [0x40 | (n >> 8), n & 0xff]);
const el = (id, payload) => [...id, ...size(payload.length), ...payload];
const text = (value) => [...value].map((char) => char.charCodeAt(0));
const head = [...text('OpusHead'), 1, 1, 0x38, 0x01, 0x80, 0xbb, 0, 0, 0, 0, 0];
const block = (frame) => el([0xa3], [0x81, 0, 0, 0x80, ...frame]);
// 0x78 = paquete de 20 ms con un solo cuadro (960 muestras).
const frameA = [0x78, 1, 2, 3];
const frameB = [0x78, ...new Array(300).fill(7)];
// Calculada aparte (CRC-32 de Ogg, polinomio 0x04c11db7) sobre la primera página.
const CRC_FIRST_PAGE = 0x631d844d;
const webm = (blocks, codec = 'A_OPUS') => new Uint8Array([
  ...el([0x1a, 0x45, 0xdf, 0xa3], el([0x42, 0x82], text('webm'))),
  0x18, 0x53, 0x80, 0x67, ...UNKNOWN,
  ...el([0x16, 0x54, 0xae, 0x6b], el([0xae], [...el([0xd7], [1]), ...el([0x86], text(codec)), ...el([0x63, 0xa2], head)])),
  0x1f, 0x43, 0xb6, 0x75, ...UNKNOWN,
  ...el([0xe7], [0]),
  ...blocks.flat()
]);

describe('notas de voz: de WebM a OGG', () => {
  it('lee la cabecera y los paquetes del WebM', () => {
    const read = readWebmOpus(webm([block(frameA), block(frameB)]));
    expect(Array.from(read.head)).toEqual(head);
    expect(read.packets.map((packet) => packet.length)).toEqual([4, 301]);
    expect(Array.from(read.packets[0])).toEqual(frameA);
  });

  it('duración de un paquete Opus según su primer byte', () => {
    expect(opusPacketSamples([0x78])).toBe(960); // 20 ms
    expect(opusPacketSamples([0x79])).toBe(1920); // dos cuadros de 20 ms
    expect(opusPacketSamples([0x7b, 0x03])).toBe(2880); // tres cuadros
    expect(opusPacketSamples([0x08])).toBe(960); // SILK 20 ms
    expect(opusPacketSamples([0x80])).toBe(120); // CELT 2.5 ms
  });

  it('arma un OGG válido: páginas, orden, duración y suma de control', () => {
    const { bytes, seconds } = webmOpusToOgg(webm([block(frameA), block(frameB), block(frameA)]));
    expect(seconds).toBeCloseTo(0.06, 5);
    const view = new DataView(bytes.buffer);
    const pages = [];
    let pos = 0;
    while (pos < bytes.length) {
      expect(String.fromCharCode(...bytes.subarray(pos, pos + 4))).toBe('OggS');
      const segments = bytes[pos + 26];
      const lacing = Array.from(bytes.subarray(pos + 27, pos + 27 + segments));
      const body = lacing.reduce((sum, n) => sum + n, 0);
      pages.push({ flags: bytes[pos + 5], granule: view.getUint32(pos + 6, true), sequence: view.getUint32(pos + 18, true), lacing, start: pos + 27 + segments });
      pos += 27 + segments + body;
    }
    expect(pos).toBe(bytes.length);
    expect(pages.map((page) => page.sequence)).toEqual([0, 1, 2]);
    expect(pages.map((page) => page.flags)).toEqual([0x02, 0, 0x04]);
    expect(String.fromCharCode(...bytes.subarray(pages[0].start, pages[0].start + 8))).toBe('OpusHead');
    expect(String.fromCharCode(...bytes.subarray(pages[1].start, pages[1].start + 8))).toBe('OpusTags');
    expect(pages[2].granule).toBe(2880);
    // Un paquete de 301 bytes ocupa dos segmentos (255 + 46).
    expect(pages[2].lacing).toEqual([4, 255, 46, 4]);
    expect(view.getUint32(22, true)).toBe(CRC_FIRST_PAGE);
  });

  it('un paquete de 255 bytes exactos cierra con un segmento vacío', () => {
    const { bytes } = buildOggOpus({ head: new Uint8Array(head), packets: [new Uint8Array([0x78, ...new Array(254).fill(1)])] });
    const third = 28 + head.length + 28 + 19;
    expect(Array.from(bytes.subarray(third + 27, third + 29))).toEqual([255, 0]);
  });

  it('rechaza lo que no es audio Opus o está vacío', () => {
    expect(() => readWebmOpus(webm([block(frameA)], 'A_VORBIS'))).toThrow(/no es audio Opus/);
    expect(() => readWebmOpus(webm([]))).toThrow(/vacía/);
    expect(() => readWebmOpus(new Uint8Array([1, 2, 3]))).toThrow(/no es audio Opus/);
  });
});

describe('notas de voz: grabación', () => {
  it('elige el formato que WhatsApp acepta directo antes que WebM', () => {
    expect(pickRecorderType(() => true)).toBe('audio/ogg;codecs=opus');
    expect(pickRecorderType((type) => type.includes('webm') || type.includes('mp4'))).toBe('audio/webm;codecs=opus');
    expect(pickRecorderType((type) => type === 'audio/mp4')).toBe('audio/mp4');
    expect(pickRecorderType(() => false)).toBe('');
  });
  it('deja el archivo con el tipo y nombre que WhatsApp espera', () => {
    const raw = new Uint8Array([1, 2, 3]);
    expect(prepareVoiceNote(raw, 'audio/ogg; codecs=opus')).toEqual({ bytes: raw, type: 'audio/ogg', filename: 'nota-de-voz.ogg' });
    expect(prepareVoiceNote(raw, 'audio/mp4')).toEqual({ bytes: raw, type: 'audio/mp4', filename: 'nota-de-voz.m4a' });
    const converted = prepareVoiceNote(webm([block(frameA)]), 'audio/webm;codecs=opus');
    expect([converted.type, converted.filename]).toEqual(['audio/ogg', 'nota-de-voz.ogg']);
    expect(() => prepareVoiceNote(raw, 'audio/wav')).toThrow(/no acepta/);
  });
  it('reloj de grabación', () => {
    expect([clockLabel(0), clockLabel(9.9), clockLabel(75)]).toEqual(['0:00', '0:09', '1:15']);
  });
});
