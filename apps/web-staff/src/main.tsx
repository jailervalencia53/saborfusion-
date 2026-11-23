import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Bell, Check, ChevronRight, CircleAlert, Coffee, LogOut, RefreshCw, Users, Volume2 } from 'lucide-react';
import { io } from 'socket.io-client';
import '@fontsource/dm-sans/latin-400.css';
import '@fontsource/dm-sans/latin-700.css';
import '@fontsource/playfair-display/latin-600.css';
import { getOrders, message, request, StaffError, type Order, type Page, type ReadyNotice, type Session, type Table } from './api';
import './styles.css';

const labels: Record<Order['status'], string> = {
  PENDING: 'Pendiente', ACCEPTED: 'Aceptado', PREPARING: 'En preparación', READY: 'Listo', DELIVERED: 'Entregado', CANCELLED: 'Cancelado',
};
const time = (value: string) => new Intl.DateTimeFormat('es-PE', {hour: '2-digit', minute: '2-digit'}).format(new Date(value));
const tableNumber = (number: number) => String(number).padStart(2, '0');

function useResource<T>(load: (signal: AbortSignal) => Promise<T>, revision: number, expire: () => void) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).then(value => {
      if (!controller.signal.aborted) { setData(value); setError(''); }
    }).catch(reason => {
      if (controller.signal.aborted) return;
      if (reason instanceof StaffError && reason.status === 401) expire();
      else setError(message(reason));
    });
    return () => controller.abort();
  }, [load, revision, expire]);
  return {data, error};
}

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const expire = useCallback(() => {setSession(null); setError('Tu sesión terminó. Vuelve a ingresar.');}, []);
  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(expire, Math.max(0, Date.parse(session.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [session, expire]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const key = String(new FormData(form).get('key') || '').trim();
    setError(''); setPending(true);
    try {
      setSession(await request<Session>('/auth/session', undefined, {method: 'POST', body: JSON.stringify({key})}));
      form.reset();
    } catch (reason) { setError(message(reason)); }
    finally { setPending(false); }
  }

  async function signOut() {
    if (!session || pending) return;
    setError(''); setPending(true);
    try {
      await request('/auth/session', session.token, {method: 'DELETE'});
      setSession(null);
    } catch (reason) {
      if (reason instanceof StaffError && reason.status === 401) expire();
      else setError('No se pudo cerrar la sesión. Vuelve a intentarlo.');
    } finally { setPending(false); }
  }

  return <div className="shell">
    <header className="top"><div className="brand"><Coffee aria-hidden="true" size={21}/> Saborfusión Restaurant</div>
      {session && <button className="subtle" type="button" onClick={() => void signOut()} disabled={pending}><LogOut size={17} aria-hidden="true"/> Salir</button>}
    </header>
    {session ? <Dashboard token={session.token} expire={expire} error={error}/> :
      <main className="login">
        <div className="login-icon"><Users aria-hidden="true"/></div>
        <h1>Panel de mozos</h1>
        <form onSubmit={signIn}>
          <label htmlFor="key">Clave de acceso de mozos</label>
          <input id="key" name="key" type="password" required minLength={32} maxLength={128} autoComplete="off"/>
          <button className="primary" disabled={pending}>{pending ? 'Ingresando…' : 'Ingresar'}</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}
      </main>}
  </div>;
}

function Dashboard({token, expire, error}: {token: string; expire: () => void; error: string}) {
  const [selected, setSelected] = useState('');
  const [revision, setRevision] = useState(0);
  const [connection, setConnection] = useState<'connecting' | 'live' | 'offline'>('connecting');
  const [notices, setNotices] = useState<ReadyNotice[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [noticeError, setNoticeError] = useState('');
  const [noticeLoading, setNoticeLoading] = useState(true);
  const [morePending, setMorePending] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [sound, setSound] = useState(false);
  const [soundError, setSoundError] = useState('');
  const audio = useRef<AudioContext | null>(null);
  const seen = useRef(new Set<string>());
  const historyAnchor = useRef<Set<string> | null>(null);
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  const tables = useResource(useCallback((signal: AbortSignal) => request<{data: Table[]}>('/tables', token, {signal}), [token]), revision, expire);
  const merge = useCallback((incoming: ReadyNotice[]) => {
    for (const notice of incoming) seen.current.add(notice.eventId);
    setNotices(previous => {
      const merged = new Map(previous.map(notice => [notice.eventId, notice]));
      for (const notice of incoming) merged.set(notice.eventId, notice);
      return [...merged.values()].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function loadHistory() {
      let next: string | null = null;
      const known = historyAnchor.current;
      let latest: Set<string> | undefined;
      try {
        do {
          const page: Page<ReadyNotice> = await request('/notifications' + (next ? '?before=' + next : ''), token, {signal: controller.signal});
          if (controller.signal.aborted) return;
          latest ??= new Set(page.data.map(notice => notice.eventId));
          const overlaps = page.data.some(notice => known?.has(notice.eventId));
          merge(page.data);
          next = page.next;
          if (!known) setCursor(next);
          if (!known || overlaps) break;
        } while (next);
        historyAnchor.current = latest ?? new Set();
        setNoticeError('');
      } catch (reason) {
        if (controller.signal.aborted) return;
        if (reason instanceof StaffError && reason.status === 401) expire();
        else setNoticeError(message(reason));
      } finally { if (!controller.signal.aborted) setNoticeLoading(false); }
    }
    void loadHistory();
    return () => controller.abort();
  }, [token, revision, expire, merge]);

  useEffect(() => {
    const socket = io({path: '/staff/socket.io', transports: ['websocket'], auth: {token}});
    socket.on('connect', () => {setConnection('live'); refresh();});
    socket.on('disconnect', () => {setConnection('offline'); refresh();});
    socket.on('connect_error', () => setConnection('offline'));
    socket.on('staff.ready', (notice: ReadyNotice) => {
      if (!seen.current.has(notice.eventId)) {
        merge([notice]);
        setAnnouncement('Pedido listo para mesa ' + tableNumber(notice.tableNumber));
        const context = audio.current;
        if (context?.state === 'running') playNotice(context);
      }
      refresh();
    });
    socket.on('staff.delivered', refresh);
    const interval = window.setInterval(refresh, 15_000);
    return () => {socket.removeAllListeners(); socket.disconnect(); window.clearInterval(interval);};
  }, [token, refresh, merge]);

  useEffect(() => () => {const context = audio.current; if (context) void context.close().catch(() => {});}, []);

  async function toggleSound() {
    setSoundError('');
    try {
      const context = audio.current ?? new AudioContext();
      audio.current = context;
      if (sound) await context.suspend();
      else await context.resume();
      setSound(!sound);
    } catch { setSoundError('El navegador no pudo habilitar sonido.'); }
  }

  async function loadMore() {
    if (!cursor || morePending) return;
    setMorePending(true);
    try {
      const page = await request<Page<ReadyNotice>>('/notifications?before=' + cursor, token);
      merge(page.data);
      setCursor(page.next);
      setNoticeError('');
    } catch (reason) {
      if (reason instanceof StaffError && reason.status === 401) expire();
      else setNoticeError(message(reason));
    } finally { setMorePending(false); }
  }

  const allTables = tables.data?.data ?? [];
  const table = allTables.find(entry => entry.id === selected) ?? allTables[0];
  return <main className="dashboard">
    <section className="title">
      <div><h1>Panel de mozos</h1><p>Mesas, pedidos y avisos de cocina</p></div>
      <div className="tools">
        <span role="status" className={'connection ' + connection}><i/>{connection === 'live' ? 'En vivo' : connection === 'offline' ? 'Conexión perdida' : 'Conectando…'}</span>
        <button type="button" className="subtle" onClick={() => void toggleSound()} aria-pressed={sound}><Volume2 size={17} aria-hidden="true"/>{sound ? 'Silenciar avisos' : 'Activar sonido'}</button>
        <button type="button" className="subtle icon" aria-label="Actualizar" onClick={refresh}><RefreshCw size={17} aria-hidden="true"/></button>
      </div>
    </section>
    {error && <p className="error" role="alert">{error}</p>}
    {connection === 'offline' && <p className="warning"><CircleAlert size={17} aria-hidden="true"/> Los avisos se sincronizarán cuando vuelva la conexión en vivo.</p>}
    {soundError && <p className="error" role="alert">{soundError}</p>}
    <div className="sr-only" role="status">{announcement}</div>
    <div className="layout">
      <div className="operations">
        <section className="panel" aria-labelledby="table-title">
          <div className="panel-title"><h2 id="table-title">Mesas</h2><span>{allTables.length ? allTables.length + ' registradas' : ''}</span></div>
          {tables.error && <p className="error" role="alert">{tables.error}</p>}
          {!tables.data && !tables.error && <p className="empty" role="status">Cargando mesas…</p>}
          {tables.data && !allTables.length && <p className="empty">Todavía no hay mesas registradas.</p>}
          <div className="tables">
            {allTables.map(entry => <button type="button" className="table" key={entry.id} aria-pressed={entry.id === table?.id} onClick={() => setSelected(entry.id)}>
              <span className="table-label">Mesa {tableNumber(entry.number)}</span>
              <span className="capacity"><Users size={14} aria-hidden="true"/>{entry.capacity} personas</span>
              <span className={'state ' + (entry.session && entry.active ? 'occupied' : '')}>{!entry.active ? 'Inactiva' : entry.status === 'OUT_OF_SERVICE' ? 'Fuera de servicio' : entry.session ? 'Ocupada' : 'Disponible'}</span>
            </button>)}
          </div>
        </section>
        {table && <Orders key={table.id} table={table} token={token} revision={revision} refresh={refresh} expire={expire} disabled={connection !== 'live'}/>}
      </div>
      <aside className="panel notices" aria-labelledby="notice-title">
        <div className="panel-title"><h2 id="notice-title"><Bell size={22} aria-hidden="true"/> Avisos de cocina</h2></div>
        {noticeError && <p className="error" role="alert">{noticeError}</p>}
        {noticeLoading ? <p className="empty" role="status">Cargando avisos…</p> : !notices.length && !noticeError && <p className="empty">Aún no hay pedidos listos.</p>}
        <ul>
          {notices.map(notice => {
            const destination = allTables.find(entry => entry.id === notice.tableId);
            const content = <><span><strong>Mesa {tableNumber(notice.tableNumber)}</strong><small>Pedido listo · {notice.orderId.slice(0, 8)}</small></span><time dateTime={notice.occurredAt}>{time(notice.occurredAt)}</time></>;
            return <li key={notice.eventId}>{destination ? <button type="button" onClick={() => setSelected(destination.id)}>{content}<ChevronRight size={16} aria-hidden="true"/></button> : <div>{content}</div>}</li>;
          })}
        </ul>
        {cursor && <button type="button" className="subtle" disabled={morePending} onClick={() => void loadMore()}>Ver avisos anteriores</button>}
      </aside>
    </div>
  </main>;
}

function Orders({table, token, revision, refresh, expire, disabled}: {
  table: Table; token: string; revision: number; refresh: () => void; expire: () => void; disabled: boolean;
}) {
  const [pending, setPending] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [delivered, setDelivered] = useState<string[]>([]);
  const orders = useResource(useCallback((signal: AbortSignal) => getOrders(table.id, token, signal), [table.id, token]), revision, expire);

  async function deliver(id: string) {
    setPending(id); setError(''); setSuccess('');
    try {
      await request('/orders/' + id + '/deliver', token, {method: 'PATCH'});
      setDelivered(previous => [...previous, id]);
      setSuccess('Pedido marcado como entregado.');
    } catch (reason) {
      if (reason instanceof StaffError && reason.status === 401) expire();
      else setError(message(reason));
    } finally { setPending(''); setConfirm(''); refresh(); }
  }

  return <section className="panel order-panel" aria-labelledby="order-title">
    <div className="panel-title"><h2 id="order-title">Pedidos · Mesa {tableNumber(table.number)}</h2>
      <span>{table.session ? 'Sesión activa desde ' + time(table.session.openedAt) : 'Sin sesión activa'}</span>
    </div>
    {(orders.error || error) && <p className="error" role="alert">{error || orders.error}</p>}
    {success && <p className="success" role="status"><Check size={17} aria-hidden="true"/>{success}</p>}
    {!orders.data && !orders.error && <p className="empty" role="status">Cargando pedidos…</p>}
    {orders.data?.length === 0 && <p className="empty">Esta mesa aún no tiene pedidos.</p>}
    <div className="order-list">
      {orders.data?.map(order => {
        const status = delivered.includes(order.id) ? 'DELIVERED' : order.status;
        return <article className="order" key={order.id}>
          <header><div><strong>Pedido {order.id.slice(0, 8)}</strong><small><time dateTime={order.createdAt}>{time(order.createdAt)}</time>{table.session?.id === order.diningSessionId ? ' · Sesión actual' : ''}</small></div><span className={'state ' + status.toLowerCase()}>{labels[status]}</span></header>
          <ul>{order.items.map(item => <li key={item.productId}><strong>{item.quantity} × {item.name}</strong>{item.notes && <small>{item.notes}</small>}</li>)}</ul>
          {order.notes && <p className="notes"><strong>Observaciones</strong> {order.notes}</p>}
          {status === 'READY' && (confirm === order.id ?
            <div className="actions"><button type="button" className="primary" disabled={disabled || !!pending || !!orders.error} onClick={() => void deliver(order.id)}>{pending ? 'Confirmando…' : 'Confirmar entrega'}</button><button type="button" className="subtle" disabled={!!pending} onClick={() => setConfirm('')}>Cancelar</button></div> :
            <button type="button" className="primary" disabled={disabled || !!pending || !!orders.error} onClick={() => setConfirm(order.id)}>Marcar entregado</button>)}
        </article>;
      })}
    </div>
  </section>;
}

function playNotice(context: AudioContext) {
  const cue = context.createOscillator();
  const gain = context.createGain();
  cue.frequency.setValueAtTime(660, context.currentTime);
  cue.frequency.setValueAtTime(880, context.currentTime + 0.1);
  gain.gain.setValueAtTime(0.12, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.25);
  cue.connect(gain).connect(context.destination);
  cue.start(); cue.stop(context.currentTime + 0.25);
}

createRoot(document.getElementById('root')!).render(<App/>);
