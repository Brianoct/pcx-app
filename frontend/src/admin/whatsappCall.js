// Audio de una llamada de WhatsApp en el navegador (WebRTC).
// El audio viaja directo entre este navegador y Meta; el servidor de PCX solo
// pasa los datos de conexión de un lado al otro.

// Meta no acepta que los datos de conexión lleguen por partes: se espera a
// que el navegador termine de reunirlos (o un tope corto) antes de enviarlos.
export const waitForIce = (pc, ms = 2500) => new Promise((resolve) => {
  if (pc.iceGatheringState === 'complete') { resolve(); return; }
  let timer = null;
  const done = () => { clearTimeout(timer); pc.removeEventListener('icegatheringstatechange', check); resolve(); };
  function check() { if (pc.iceGatheringState === 'complete') done(); }
  pc.addEventListener('icegatheringstatechange', check);
  timer = setTimeout(done, ms);
});

export const callSupported = () => typeof window !== 'undefined' && typeof RTCPeerConnection !== 'undefined'
  && Boolean(navigator.mediaDevices?.getUserMedia);

// Abre el micrófono y la conexión. `onRemote` recibe el audio del cliente.
export const openCallAudio = async (iceServers = [], onRemote = () => {}) => {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const pc = new RTCPeerConnection({ iceServers });
  stream.getTracks().forEach((track) => pc.addTrack(track, stream));
  pc.ontrack = (event) => { if (event.streams?.[0]) onRemote(event.streams[0]); };
  return { pc, stream };
};

// Contestar: con la oferta del cliente, devuelve nuestra respuesta completa.
export const answerSdp = async (pc, offerSdp) => {
  await pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });
  await pc.setLocalDescription(await pc.createAnswer());
  await waitForIce(pc);
  return pc.localDescription.sdp;
};
// Llamar: devuelve nuestra oferta completa.
export const offerSdp = async (pc) => {
  await pc.setLocalDescription(await pc.createOffer());
  await waitForIce(pc);
  return pc.localDescription.sdp;
};

export const closeCallAudio = (rtc) => {
  if (!rtc) return;
  try { rtc.stream?.getTracks().forEach((track) => track.stop()); } catch { /* ya cerrado */ }
  try { rtc.pc?.close(); } catch { /* ya cerrado */ }
};

export const callClock = (seconds = 0) => {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

// Texto de estado de la barra de llamada.
export const callPhaseLabel = (phase, seconds = 0) => ({
  incoming: 'Llamada entrante',
  connecting: 'Conectando…',
  calling: 'Llamando…',
  active: callClock(seconds)
}[phase] || '');

// Qué hacer con un aviso del canal en vivo según la llamada en pantalla.
// Devuelve la acción a ejecutar: { do: 'ring' | 'dismiss' | 'apply_answer' | 'activate' | 'finish' | 'ignore', ... }.
export const reduceCallEvent = (current, event, payload = {}) => {
  const id = Number(payload.call_id);
  const same = current && Number(current.callId) === id;
  if (event === 'incoming') return current ? { do: 'ignore' } : { do: 'ring', call: { phase: 'incoming', callId: id, conversationId: Number(payload.conversation_id), name: String(payload.name || 'Cliente') } };
  // Otra persona (u otro equipo mío) tomó o rechazó la llamada que me sonaba.
  if (event === 'claimed') return same && current.phase === 'incoming' ? { do: 'dismiss' } : { do: 'ignore' };
  if (event === 'answer') return { do: 'apply_answer', callId: id, sdp: String(payload.sdp || '') };
  if (event === 'status' && same) {
    if (payload.status === 'accepted' && current.phase === 'calling') return { do: 'activate' };
    if (payload.status === 'rejected') return { do: 'finish', note: 'El cliente rechazó la llamada.' };
    return { do: 'ignore' };
  }
  if (event === 'ended' && same) {
    const note = current.phase === 'calling' && payload.status === 'missed' ? 'El cliente no contestó.' : payload.status === 'failed' ? 'La llamada falló.' : '';
    return { do: 'finish', note };
  }
  return { do: 'ignore' };
};

// La bandeja se abrió desde el aviso de una llamada: «#/whatsapp?call=7&answer=1».
// Devuelve { callId, answer } o null.
export const parseCallLaunch = (hash = '') => {
  const query = String(hash || '').split('?')[1] || '';
  const params = new URLSearchParams(query);
  const callId = Number.parseInt(params.get('call') || '', 10);
  if (!Number.isInteger(callId) || callId <= 0) return null;
  return { callId, answer: params.get('answer') === '1' };
};
