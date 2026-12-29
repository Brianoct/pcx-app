import { useState } from 'react';
import { INSTALL_STEPS, askInstall, setInstallLater, useInstall } from '../installApp';

// Casi todo el equipo entra por celular: con el ícono no hay que buscar la
// página. Solo aparece en celulares donde todavía no está instalada.
export default function InstallCard() {
  const { kind, later, canPrompt } = useInstall();
  const [asked, setAsked] = useState(false);
  const steps = asked && !canPrompt;
  if (!INSTALL_STEPS[kind] || later) return null;
  const install = async () => { if (!(await askInstall())) setAsked(true); };
  return (
    <section className="hm-install" aria-label="Instalar la app">
      <img src="/apple-touch-icon.png" alt="" width="44" height="44" />
      <div>
        <b>Ten PCX en tu celular</b>
        <p role="status">{steps ? INSTALL_STEPS[kind] : 'Entra tocando un ícono, sin buscar la página.'}</p>
      </div>
      <span>
        {!steps && <button type="button" className="crm-second-btn" onClick={install}>Instalar</button>}
        <button type="button" className="stk-link" onClick={() => setInstallLater(true)}>{steps ? 'Listo' : 'Ahora no'}</button>
      </span>
    </section>
  );
}
