import { useEffect, useState } from 'react';
import AdminSheet, { Field, Switch } from '../admin/AdminSheet';
import { apiRequest } from '../apiClient';
import { looksLikeMapsLink, parseGpsInput } from '../gps';
import { useToast } from '../ui/toastContext';
import '../stock.css';
import '../crm.css';
import '../admin/admin.css';
import '../production/production.css';

// Envío dentro de la ciudad: cuánto se cobra según la distancia en línea recta
// desde el almacén. Lo usan Cotizar y el chat. Editan Almacén y Admin (lo exige
// el servidor); el resto consulta.
const money = (value) => `${Number(value).toLocaleString('es-BO', { maximumFractionDigits: 2 })} Bs`;

// Coordenadas o link de Maps; los links cortos los abre el servidor.
const readPoint = async (text, token) => {
  const gps = parseGpsInput(text);
  if (gps || !looksLikeMapsLink(text)) return gps;
  const found = await apiRequest('/api/delivery/resolve', { method: 'POST', token, body: { link: text.trim() } });
  return Number.isFinite(Number(found?.lat)) && Number.isFinite(Number(found?.lng)) ? { lat: Number(found.lat), lng: Number(found.lng) } : null;
};
const BAD_POINT = 'Pega las coordenadas o un link de Google Maps';

function Calculator({ token }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const calculate = async (event) => {
    event.preventDefault();
    setLoading(true);
    try {
      const gps = await readPoint(text, token);
      setResult(gps ? await apiRequest('/api/delivery/quote', { method: 'POST', token, body: gps }) : { problem: BAD_POINT });
    } catch (err) {
      setResult({ problem: err.message || 'No se pudo calcular' });
    } finally {
      setLoading(false);
    }
  };
  return (
    <form className="ad-card" onSubmit={calculate}>
      <h3>¿Cuánto cuesta enviar?</h3>
      <div className="ad-join">
        <input type="text" value={text} aria-label="Ubicación del cliente" placeholder="Pega la ubicación del cliente" onChange={(event) => { setText(event.target.value); setResult(null); }} />
        <button type="submit" className="btn btn-primary ad-add" disabled={loading || !text.trim()}>{loading ? 'Calculando…' : 'Calcular'}</button>
      </div>
      {result && (
        <p className={`pr-status is-${result.problem ? 'bad' : result.in_range ? 'ok' : 'warn'}`} role="status">
          {result.problem || (result.in_range ? <><b>{money(result.price_bs)}</b> · {result.city}, a {result.distance_km} km del almacén</> : result.message || 'Fuera de cobertura')}
          {result.maps_url && <> · <a href={result.maps_url} target="_blank" rel="noopener noreferrer">ver en el mapa</a></>}
        </p>
      )}
    </form>
  );
}

function CitySheet({ city, token, onClose, onSaved }) {
  const toast = useToast();
  const initial = { active: Boolean(city.active), point: city.origin_lat === null ? '' : `${city.origin_lat}, ${city.origin_lng}`, rings: city.rings.map((ring) => ({ max_km: String(ring.max_km), price_bs: String(ring.price_bs) })) };
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const setRing = (index, field, value) => setDraft({ ...draft, rings: draft.rings.map((ring, i) => (i === index ? { ...ring, [field]: value } : ring)) });

  const save = async () => {
    const rings = draft.rings.filter((ring) => ring.max_km.trim() || ring.price_bs.trim());
    if (rings.some((ring) => !(Number(ring.max_km) > 0) || ring.price_bs.trim() === '')) { toast.error('Cada tramo necesita kilómetros y precio'); return; }
    setSaving(true);
    try {
      const body = { active: draft.active, rings: rings.map((ring) => ({ max_km: Number(ring.max_km), price_bs: Number(ring.price_bs) })) };
      if (draft.point.trim() && draft.point !== initial.point) {
        const gps = await readPoint(draft.point, token);
        if (!gps) { toast.error(BAD_POINT); return; }
        Object.assign(body, { origin_lat: gps.lat, origin_lng: gps.lng });
      }
      const data = await apiRequest(`/api/delivery/settings/${encodeURIComponent(city.city)}`, { method: 'PATCH', token, body });
      toast.success(`Envío en ${city.city} guardado`);
      onSaved(data.cities);
    } catch (err) {
      toast.error(err.message || 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };
  return (
    <AdminSheet title={`Envío en ${city.city}`} subtitle="Distancia en línea recta desde el almacén" dirty={dirty} onClose={onClose} onSubmit={save} footer={<button type="submit" className="btn btn-primary ad-add" disabled={!dirty || saving}>Guardar</button>}>
      <div className="ad-setting"><span>Se ofrece envío local</span><Switch on={draft.active} label="Se ofrece envío local" onChange={() => setDraft({ ...draft, active: !draft.active })} /></div>
      <div className="pr-rings">
        <span>Hasta (km)</span><span>Precio (Bs)</span><span />
        {draft.rings.map((ring, index) => (
          <div key={index}>
            <input type="number" min="0.5" step="0.5" inputMode="decimal" aria-label={`Kilómetros del tramo ${index + 1}`} value={ring.max_km} onChange={(event) => setRing(index, 'max_km', event.target.value)} />
            <input type="number" min="0" step="1" inputMode="decimal" aria-label={`Precio del tramo ${index + 1}`} value={ring.price_bs} onChange={(event) => setRing(index, 'price_bs', event.target.value)} />
            <button type="button" className="stk-link" onClick={() => setDraft({ ...draft, rings: draft.rings.filter((_, i) => i !== index) })}>Quitar</button>
          </div>
        ))}
      </div>
      <button type="button" className="crm-second-btn" onClick={() => setDraft({ ...draft, rings: [...draft.rings, { max_km: '', price_bs: '' }] })}>Agregar tramo</button>
      <p className="pr-soft">Más lejos que el último tramo queda fuera de cobertura y se cotiza aparte.</p>
      <Field label="Ubicación del almacén" hint="Coordenadas o link de Google Maps" wide><input type="text" value={draft.point} onChange={(event) => setDraft({ ...draft, point: event.target.value })} /></Field>
    </AdminSheet>
  );
}

export default function LocalDelivery({ token }) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState('');
  const [editing, setEditing] = useState(null);
  useEffect(() => {
    let active = true;
    apiRequest('/api/delivery/settings', { token }).then((res) => { if (active) setData(res); }).catch((err) => { if (active) setFailed(err.message || 'No se pudo cargar'); });
    return () => { active = false; };
  }, [token]);
  const open = data?.cities.find((city) => city.city === editing);

  return (
    <div className="pr-page is-narrow">
      <header className="pr-head"><div><h2>Envío local</h2><p>Lo que se cobra por llevar el pedido dentro de la ciudad.</p></div></header>
      {failed && <div className="ad-note is-warn" role="alert">{failed}</div>}
      {!data && !failed && <p className="ad-loading">Cargando…</p>}
      {data && <Calculator token={token} />}
      <div className="pr-cities">
        {(data?.cities || []).map((city) => {
          const problem = !city.active ? 'No se ofrece' : city.origin_lat === null ? 'Falta la ubicación del almacén' : city.rings.length === 0 ? 'Faltan los precios' : '';
          return (
            <section key={city.city} className="ad-card">
              <div className="pr-section-head"><h3>{city.city}</h3>{problem && <em className="pr-pill is-warn">{problem}</em>}{data.can_manage && <button type="button" className="crm-second-btn" onClick={() => setEditing(city.city)}>Editar</button>}</div>
              {city.rings.length > 0 && (
                <table className="pr-table"><tbody>{city.rings.map((ring, index) => <tr key={ring.max_km}><td>{index === 0 ? `Hasta ${ring.max_km} km` : `De ${city.rings[index - 1].max_km} a ${ring.max_km} km`}</td><td><b>{money(ring.price_bs)}</b></td></tr>)}</tbody></table>
              )}
              {city.origin_lat !== null && <a className="pr-map" href={`https://www.google.com/maps?q=${city.origin_lat},${city.origin_lng}`} target="_blank" rel="noopener noreferrer">Ver el almacén en el mapa</a>}
            </section>
          );
        })}
      </div>
      {open && <CitySheet city={open} token={token} onClose={() => setEditing(null)} onSaved={(cities) => { setData({ ...data, cities }); setEditing(null); }} />}
    </div>
  );
}
