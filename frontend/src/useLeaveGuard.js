import { useEffect } from 'react';

// Con cambios sin guardar, pregunta antes de cerrar la pestaña o de ir a otra
// sección por un enlace del menú.
export function useLeaveGuard(active, message) {
  useEffect(() => {
    if (!active) return undefined;
    const onUnload = (event) => { event.preventDefault(); event.returnValue = ''; };
    const onClick = (event) => {
      const link = event.target.closest?.('a[href]');
      if (!link || link.target === '_blank' || link.href === window.location.href) return;
      if (window.confirm(message)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [active, message]);
}
