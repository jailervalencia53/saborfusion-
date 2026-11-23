import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { ApiError, getProduct, type Product } from '@/lib/api';
import { cartCount, cartReducer, cartTotal, emptyCart, persistCart, restoreCart, type CartAction, type CheckResult } from './model';
import { loadPending } from '@/orders/api';

function useCartState() {
  const intentRef=useRef<string|null>(loadPending()?.key??null);
  const completedIntents=useRef(new Set<string>());
  const [locked,setLocked]=useState(()=>Boolean(intentRef.current));
  const lockedRef=useRef(locked);lockedRef.current=locked;
  const lock=useCallback((key:string)=>{intentRef.current=key;lockedRef.current=true;setLocked(true);},[]);
  const unlock=useCallback((key:string)=>{if(intentRef.current!==key)return;intentRef.current=null;lockedRef.current=false;setLocked(false);},[]);
  const completeOrder=useCallback((key:string)=>{if(completedIntents.current.has(key)||intentRef.current!==key)return;completedIntents.current.add(key);intentRef.current=null;lockedRef.current=false;setLocked(false);dispatch({type:'clear'});},[]);
  const [state, dispatch] = useReducer(cartReducer, undefined, () => {
    try { return restoreCart(window.localStorage); }
    catch { return cartReducer(emptyCart(), { type: 'announce', text: 'El almacenamiento local no está disponible. Tu carrito funcionará en esta pestaña.' }); }
  });
  const stateRef = useRef(state);
  stateRef.current = state;
  const [storageIssue, setStorageIssue] = useState(false);
  const [checking, setChecking] = useState(false);
  const [addingIds, setAddingIds] = useState<string[]>([]);
  const pendingAdds = useRef(new Map<string, AbortController>());
  const checkController = useRef<AbortController | null>(null);
  const versions = useRef(new Map<string, number>());
  const mounted = useRef(true);
  const nextVersion = (id: string): number => {
    const version = (versions.current.get(id) ?? 0) + 1;
    versions.current.set(id, version);
    return version;
  };

  useEffect(() => {
    try { setStorageIssue(!persistCart(window.localStorage, state)); }
    catch { setStorageIssue(true); }
  }, [state.items, state.fulfillment]);

  const refresh = useCallback(async () => {
    checkController.current?.abort();
    const controller = new AbortController();
    checkController.current = controller;
    const items = stateRef.current.items.filter(item => !pendingAdds.current.has(item.productId));
    if (!items.length) { setChecking(false); return; }
    setChecking(true);
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    const requests = items.map(item => ({ id: item.productId, version: nextVersion(item.productId) }));
    const results = await Promise.all(requests.map(async ({ id, version }) => {
      let result: CheckResult;
      try { result = { id, product: await getProduct(id, controller.signal) }; }
      catch (error: unknown) { result = error instanceof ApiError && error.status === 404 ? { id, unavailable: true } : { id, failed: true }; }
      return { result, version };
    }));
    window.clearTimeout(timeout);
    if (!mounted.current || checkController.current !== controller) return;
    // Un timeout no equivale a un producto retirado. Mantenerlo como no verificado.
    const currentResults = results.filter(({ result, version }) => versions.current.get(result.id) === version).map(({ result }) => result);
    dispatch({ type: 'sync', results: currentResults });
    setChecking(false);
  }, []);

  const ids = state.items.map(item => item.productId).join('|');
  useEffect(() => { if (ids) void refresh(); }, [ids, refresh]);
  useEffect(() => {
    mounted.current = true;
    const onFocus = () => { void refresh(); };
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      mounted.current = false;
      checkController.current?.abort();
      pendingAdds.current.forEach(controller => controller.abort());
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  const add = useCallback(async (displayed: Product) => {
    if(lockedRef.current){dispatch({type:'announce',text:'Recupera la confirmación pendiente antes de modificar el carrito.'});return;}
    if (!displayed.available) { dispatch({ type: 'announce', text: `${displayed.name} no está disponible y no se añadió.` }); return; }
    if (pendingAdds.current.has(displayed.id)) return;
    const controller = new AbortController();
    pendingAdds.current.set(displayed.id, controller);
    const version = nextVersion(displayed.id);
    setAddingIds([...pendingAdds.current.keys()]);
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    try {
      const current = await getProduct(displayed.id, controller.signal);
      if (!mounted.current || lockedRef.current || versions.current.get(displayed.id) !== version) return;
      if (!current.available) {
        dispatch({ type: 'sync', results: [{ id: current.id, unavailable: true }] });
        dispatch({ type: 'announce', text: `${current.name} ya no está disponible y no se añadió.` });
      } else {
        dispatch({ type: 'add', product: current });
        if (current.price !== displayed.price) dispatch({ type: 'announce', text: `El precio de ${current.name} se actualizó a ${current.price} PEN. Se añadió al carrito con el precio vigente.` });
      }
    } catch (error: unknown) {
      if (!mounted.current) return;
      if (error instanceof ApiError && error.status === 404) {
        dispatch({ type: 'sync', results: [{ id: displayed.id, unavailable: true }] });
        dispatch({ type: 'announce', text: `${displayed.name} ya no está disponible y no se añadió.` });
      } else dispatch({ type: 'announce', text: `No se pudo verificar ${displayed.name}. No se añadió; vuelve a intentarlo.` });
    } finally {
      window.clearTimeout(timeout);
      pendingAdds.current.delete(displayed.id);
      if (mounted.current) setAddingIds([...pendingAdds.current.keys()]);
    }
  }, []);

  const act = useCallback((action: CartAction) => {if(!lockedRef.current||['announce','dismiss-notices'].includes(action.type))dispatch(action);}, []);
  return useMemo(() => ({ state, act, add, refresh, checking, storageIssue, addingIds, locked,lock,unlock,completeOrder,count: cartCount(state.items), total: cartTotal(state.items) }), [state, act, add, refresh, checking, storageIssue, addingIds,locked,lock,unlock,completeOrder]);
}

const CartContext = createContext<ReturnType<typeof useCartState> | null>(null);
export function CartProvider({ children }: { children: ReactNode }) { return <CartContext.Provider value={useCartState()}>{children}</CartContext.Provider>; }
export function useCart() {
  const cart = useContext(CartContext);
  if (!cart) throw new Error('El carrito requiere CartProvider');
  return cart;
}
export function CartFeedback() {
  const { state } = useCart();
  return <p className="cart-feedback" role="status" aria-live="polite" aria-atomic="true"><span key={state.announcement.sequence}>{state.announcement.text}</span></p>;
}
