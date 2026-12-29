import { readAccounts } from './login/loginRules';

// Entrada del equipo en el pie de las páginas públicas. Solo se ve en equipos
// donde ya entró alguien de PCX: los clientes la confundían con su cuenta. Es un
// enlace completo para que el ingreso cargue sin los rastreadores de publicidad.
export default function TeamLink({ className, before = null }) {
  if (readAccounts().length === 0) return null;
  return <>{before}<a href="/equipo/" className={className}>Equipo PCX</a></>;
}
