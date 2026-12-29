// Llamadas de WhatsApp en la bandeja: estado de la llamada en pantalla y sus
// acciones (contestar, rechazar, llamar, colgar, silenciar).
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../apiClient';
import { answerSdp, callSupported, closeCallAudio, offerSdp, openCallAudio, parseCallLaunch, reduceCallEvent } from './whatsappCall';

const MIC_ERROR = 'No se pudo usar el micrófono. Permítelo en los ajustes del navegador para este sitio.';

export function useWhatsAppCalls({ token, onError = () => {}, onChanged = () => {} }) {
  const [enabled, setEnabled] = useState(false);
  const [call, setCallState] = useState(null); // { phase, callId, conversationId, name, startedAt, muted }
  const [seconds, setSeconds] = useState(0);
  const [permissionFor, setPermissionFor] = useState(null); // conversación a la que falta pedir permiso
  const callRef = useRef(null);
  const rtcRef = useRef(null);
  const audioRef = useRef(null);
  const configRef = useRef({ ice: [], ring: 60 });
  const answersRef = useRef(new Map()); // respuestas de Meta que llegaron antes de conocer la llamada
  const ringRef = useRef(null);
  // Las funciones de la pantalla cambian en cada dibujo: se guardan aparte
  // para que las acciones de la llamada no se rearmen cada vez.
  const hooksRef = useRef({ onError, onChanged });
  useEffect(() => { hooksRef.current = { onError, onChanged }; });

  const setCall = useCallback((next) => { callRef.current = next; setCallState(next); }, []);

  const stopRing = useCallback(() => {
    if (!ringRef.current) return;
    clearInterval(ringRef.current.timer); clearTimeout(ringRef.current.expiry);
    try { ringRef.current.context?.close(); } catch { /* ya cerrado */ }
    ringRef.current = null;
  }, []);
  const finish = useCallback((note = '') => {
    stopRing();
    closeCallAudio(rtcRef.current);
    rtcRef.current = null;
    if (audioRef.current) audioRef.current.srcObject = null;
    setCall(null);
    setSeconds(0);
    if (note) hooksRef.current.onError(note);
    hooksRef.current.onChanged();
  }, [setCall, stopRing]);

  // Timbre: dos tonos cortos cada dos segundos, hasta contestar o que deje de sonar.
  const startRing = useCallback(() => {
    stopRing();
    let context = null;
    const beep = () => {
      try {
        context = context || new (window.AudioContext || window.webkitAudioContext)();
        [0, 0.35].forEach((offset) => {
          const osc = context.createOscillator(); const gain = context.createGain();
          osc.frequency.value = 520; gain.gain.value = 0.08;
          osc.connect(gain); gain.connect(context.destination);
          osc.start(context.currentTime + offset); osc.stop(context.currentTime + offset + 0.25);
        });
        if (ringRef.current) ringRef.current.context = context;
      } catch { /* sin sonido: la barra igual se ve */ }
    };
    ringRef.current = {
      context: null,
      timer: setInterval(beep, 2000),
      expiry: setTimeout(() => { if (callRef.current?.phase === 'incoming') finish(); }, configRef.current.ring * 1000)
    };
    beep();
  }, [finish, stopRing]);

  const playRemote = useCallback((stream) => {
    if (!audioRef.current) return;
    audioRef.current.srcObject = stream;
    audioRef.current.play?.().catch(() => {});
  }, []);

  const applyAnswer = useCallback((callId, sdp) => {
    const current = callRef.current;
    if (!current || current.callId !== callId || !rtcRef.current || current.answered) { answersRef.current.set(callId, sdp); return; }
    callRef.current = { ...current, answered: true };
    rtcRef.current.pc.setRemoteDescription({ type: 'answer', sdp }).catch(() => finish('No se pudo conectar el audio de la llamada.'));
  }, [finish]);

  // Avisos del canal en vivo (los entrega la pantalla de la bandeja).
  const handleSocketEvent = useCallback((event, payload) => {
    if (!enabled) return;
    const action = reduceCallEvent(callRef.current, event, payload);
    if (action.do === 'ring') { setCall(action.call); startRing(); }
    else if (action.do === 'dismiss') finish();
    else if (action.do === 'apply_answer') applyAnswer(action.callId, action.sdp);
    else if (action.do === 'activate') { setCall({ ...callRef.current, phase: 'active', startedAt: Date.now() }); }
    else if (action.do === 'finish') finish(action.note);
  }, [applyAnswer, enabled, finish, setCall, startRing]);

  // Configuración, y llamadas que ya estaban sonando al abrir la bandeja.
  useEffect(() => {
    let alive = true;
    apiRequest('/api/whatsapp/calls/config', { token }).then(async (config) => {
      if (!alive || !config?.enabled || !callSupported()) return;
      configRef.current = { ice: Array.isArray(config.ice_servers) ? config.ice_servers : [], ring: Number(config.ring_seconds) || 60 };
      setEnabled(true);
      if (alive) await launchRef.current();
    }).catch(() => {});
    return () => { alive = false; };
  }, [token]);

  // Llamadas que suenan ahora. Si la bandeja se abrió desde el aviso del
  // teléfono con «Contestar», toma esa llamada sin esperar otro toque.
  const launchRef = useRef(async () => {});
  useEffect(() => {
    launchRef.current = async () => {
      const launch = parseCallLaunch(window.location.hash);
      if (launch) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${window.location.hash.split('?')[0]}`);
      if (callRef.current) return;
      const ringing = await apiRequest('/api/whatsapp/calls/ringing', { token }).catch(() => null);
      const list = Array.isArray(ringing?.calls) ? ringing.calls : [];
      const picked = (launch && list.find((item) => item.call_id === launch.callId)) || list[0];
      if (!picked || callRef.current) {
        if (launch?.answer && !picked) hooksRef.current.onError('La llamada ya terminó o la contestó otra persona.');
        return;
      }
      setCall({ phase: 'incoming', callId: picked.call_id, conversationId: picked.conversation_id, name: picked.name });
      if (launch?.answer && picked.call_id === launch.callId) answerRef.current();
      else startRing();
    };
  });
  // La bandeja ya estaba abierta y el aviso del teléfono la trajo al frente.
  useEffect(() => {
    const onHash = () => { if (enabled && parseCallLaunch(window.location.hash)) launchRef.current(); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [enabled]);

  // Reloj de la llamada en curso.
  useEffect(() => {
    if (call?.phase !== 'active') return undefined;
    const tick = () => setSeconds((Date.now() - call.startedAt) / 1000);
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [call?.phase, call?.startedAt]);

  const endOnServer = (callId) => apiRequest(`/api/whatsapp/calls/${callId}/end`, { method: 'POST', token, retries: 0 }).catch(() => {});

  const answer = async () => {
    const current = callRef.current;
    if (!current || current.phase !== 'incoming') return;
    stopRing();
    setCall({ ...current, phase: 'connecting' });
    try {
      const claimed = await apiRequest(`/api/whatsapp/calls/${current.callId}/claim`, { method: 'POST', token, retries: 0 });
      let rtc;
      try { rtc = await openCallAudio(configRef.current.ice, playRemote); } catch { throw new Error(MIC_ERROR); }
      rtcRef.current = rtc;
      const sdp = await answerSdp(rtc.pc, claimed.sdp);
      await apiRequest(`/api/whatsapp/calls/${current.callId}/accept`, { method: 'POST', token, retries: 0, body: { sdp } });
      if (callRef.current?.callId === current.callId) setCall({ ...callRef.current, phase: 'active', startedAt: Date.now() });
    } catch (err) {
      endOnServer(current.callId);
      finish(err?.message || 'No se pudo contestar la llamada.');
    }
  };

  const answerRef = useRef(answer);
  useEffect(() => { answerRef.current = answer; });

  const reject = () => {
    const current = callRef.current;
    if (!current) return;
    endOnServer(current.callId);
    finish();
  };
  const hangUp = reject;

  const start = async ({ conversationId, name }) => {
    if (!enabled || callRef.current) return;
    setPermissionFor(null);
    setCall({ phase: 'connecting', callId: null, conversationId, name });
    try {
      let rtc;
      try { rtc = await openCallAudio(configRef.current.ice, playRemote); } catch { throw new Error(MIC_ERROR); }
      rtcRef.current = rtc;
      const sdp = await offerSdp(rtc.pc);
      const created = await apiRequest(`/api/whatsapp/inbox/conversations/${conversationId}/call`, { method: 'POST', token, retries: 0, body: { sdp } });
      if (!callRef.current) { endOnServer(created.call_id); return; } // colgó mientras se iniciaba
      setCall({ ...callRef.current, phase: 'calling', callId: created.call_id });
      const early = answersRef.current.get(created.call_id);
      answersRef.current.clear();
      if (early) applyAnswer(created.call_id, early);
      else {
        // Por si la respuesta de Meta llegó antes de que este navegador escuchara.
        setTimeout(async () => {
          if (callRef.current?.callId !== created.call_id || callRef.current.answered) return;
          const state = await apiRequest(`/api/whatsapp/calls/${created.call_id}`, { token }).catch(() => null);
          if (state?.answer_sdp) applyAnswer(created.call_id, state.answer_sdp);
        }, 2500);
      }
    } catch (err) {
      if (/permiso para recibir llamadas/.test(err?.message || '')) setPermissionFor(conversationId);
      finish(err?.message || 'No se pudo iniciar la llamada.');
    }
  };

  const toggleMute = () => {
    const current = callRef.current;
    if (!current || !rtcRef.current) return;
    const muted = !current.muted;
    rtcRef.current.stream.getAudioTracks().forEach((track) => { track.enabled = !muted; });
    setCall({ ...current, muted });
  };

  // Pide permiso al cliente para llamarlo (mensaje con botones de WhatsApp).
  const askPermission = async (conversationId) => {
    try {
      await apiRequest(`/api/whatsapp/inbox/conversations/${conversationId}/messages`, {
        method: 'POST', token, retries: 0,
        body: { payload: { type: 'interactive', interactive: { type: 'call_permission_request', action: { name: 'call_permission_request' }, body: { text: '¿Nos permites llamarte por WhatsApp para atender tu pedido?' } } } }
      });
      setPermissionFor(null);
      hooksRef.current.onChanged();
    } catch (err) {
      hooksRef.current.onError(err?.message || 'No se pudo pedir el permiso.');
    }
  };

  // Al salir de la pantalla se corta la llamada y se suelta el micrófono.
  useEffect(() => () => {
    const current = callRef.current;
    if (current?.callId && current.phase !== 'incoming') {
      apiRequest(`/api/whatsapp/calls/${current.callId}/end`, { method: 'POST', token, retries: 0 }).catch(() => {});
    }
    if (ringRef.current) { clearInterval(ringRef.current.timer); clearTimeout(ringRef.current.expiry); try { ringRef.current.context?.close(); } catch { /* ya cerrado */ } }
    closeCallAudio(rtcRef.current);
  }, [token]);

  return { enabled, call, seconds, audioRef, permissionFor, setPermissionFor, handleSocketEvent, answer, reject, hangUp, start, toggleMute, askPermission };
}
