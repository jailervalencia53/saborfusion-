import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { resolveQr, type DiningContext } from './api';
import { useCustomerAccess } from './customer-access';
function readToken(): string | null {
  const values = new URLSearchParams(window.location.hash.slice(1)).getAll('qr');
  return values.length === 0 ? null : values.length === 1 ? values[0]! : '';
}
interface State { status: 'none' | 'loading' | 'ready' | 'error'; context?: DiningContext; error?: string }
const Context = createContext<{ state: State; retry: () => void; detach: () => void;customer:ReturnType<typeof useCustomerAccess> } | null>(null);
export function DiningProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState(readToken);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State>({ status: token === null ? 'none' : 'loading' });
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  const customer=useCustomerAccess(token,state.context,retry);
  useEffect(() => {
    const onHash = () => setToken(readToken());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    if (token === null || !/^[0-9a-f]{64}$/.test(token)) return;
    // Los enlaces internos desplazan la carta sin sustituir el fragmento QR.
    // El carrito no guarda credenciales; el acceso privado usa sessionStorage por pestaña.
    const onAnchor = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
      const href = anchor?.getAttribute('href');
      const element = href ? document.getElementById(href.slice(1)) : null;
      if (element) { event.preventDefault(); element.scrollIntoView?.({ behavior: 'auto', block: 'start' }); }
    };
    document.addEventListener('click', onAnchor);
    return () => document.removeEventListener('click', onAnchor);
  }, [token]);
  useEffect(() => {
    if (token === null) { setState({ status: 'none' }); return; }
    if (!/^[0-9a-f]{64}$/.test(token)) { setState({ status: 'error', error: 'El QR no tiene un formato válido. Puedes explorar la carta sin mesa.' }); return; }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    let active = true;
    setState({ status: 'loading' });
    void resolveQr(token, controller.signal).then(context => { if (active) setState({ status: 'ready', context }); }).catch((error: unknown) => {
      if (active) setState({ status: 'error', error: error instanceof Error && error.name !== 'AbortError' ? error.message : 'No se pudo verificar la mesa. Vuelve a intentarlo.' });
    }).finally(() => window.clearTimeout(timeout));
    return () => { active = false; controller.abort(); window.clearTimeout(timeout); };
  }, [token, attempt]);
  useEffect(() => {
    if (token === null || !/^[0-9a-f]{64}$/.test(token)) return;
    const interval = window.setInterval(retry, 30000);
    const onFocus = () => retry();
    const onVisible = () => { if (document.visibilityState === 'visible') retry(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(interval); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onVisible); };
  }, [token, retry]);
  const detach = () => {
    const url = new URL(window.location.href);
    url.hash = 'carta';
    window.history.replaceState(null, '', url);
    setToken(null);
    setState({ status: 'none' });
  };
  return <Context.Provider value={{ state, retry, detach,customer }}>{children}</Context.Provider>;
}
export function useDining() {
  const context = useContext(Context);
  if (!context) throw new Error('DiningProvider requerido');
  return context;
}
