import { useEffect, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { LandingContent } from '../LandingPage';

// El sitio tal como lo ve el cliente, con el borrador. Se abre dentro del
// editor en un marco propio: así el ancho del marco es el de la pantalla que
// se quiere revisar. No guarda pedidos ni cuenta visitas.
export default function Preview() {
  const [content, setContent] = useState(null);
  const [at, setAt] = useState(null);

  useEffect(() => {
    const onMessage = (event) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      if (event.data?.type === 'pcx-draft') setContent(event.data.content);
      if (event.data?.type === 'pcx-scroll') setAt({ id: event.data.id });
    };
    window.addEventListener('message', onMessage);
    window.parent.postMessage({ type: 'pcx-preview-ready' }, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const loaded = Boolean(content);
  useEffect(() => {
    if (!loaded || !at) return undefined;
    // Los productos llegan después y empujan la página: se vuelve a ubicar.
    const go = () => { if (at.id === 'top') window.scrollTo(0, 0); else document.getElementById(at.id)?.scrollIntoView({ block: 'start' }); };
    go();
    const again = setTimeout(go, 700);
    return () => clearTimeout(again);
  }, [at, loaded]);

  if (!content) return null;
  return (
    <MemoryRouter>
      <div onClickCapture={(event) => { if (event.target.closest('a')) event.preventDefault(); }}>
        <LandingContent content={content} preview />
      </div>
    </MemoryRouter>
  );
}
