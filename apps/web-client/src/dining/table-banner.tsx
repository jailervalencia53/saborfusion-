import { Armchair } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useDining } from './dining-context';
const sessionText = { OPEN: 'Sesión activa', CLOSED: 'Sesión cerrada', EXPIRED: 'Sesión expirada', NONE: 'El personal aún no ha abierto una sesión' };
export function TableBanner() {
  const { state, retry, detach } = useDining();
  if (state.status === 'none') return null;
  return <section className="table-banner container" aria-label="Mesa identificada por QR">
    <Armchair size={25} aria-hidden="true" />
    <div aria-live="polite">{state.context ? <><h2>Mesa {state.context.table.label} <span>· {state.context.table.capacity} personas</span></h2><p>Para consumir en mesa · {sessionText[state.context.session.status]}</p><small>Para confirmar un pedido, solicita al personal tu código de cliente.</small></> : <p>{state.status === 'loading' ? 'Verificando la mesa con el restaurante…' : state.error}</p>}</div>
    <div className="table-banner-actions">{state.status === 'error' && <Button variant="outline" size="small" onClick={retry}>Reintentar QR</Button>}<Button variant="ghost" size="small" onClick={detach}>Explorar sin mesa</Button></div>
  </section>;
}
