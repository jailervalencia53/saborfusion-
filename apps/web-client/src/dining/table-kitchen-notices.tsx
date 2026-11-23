import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { AdminTable } from './api';

interface ReadyNotice {
  eventId: string;
  orderId: string;
  tableNumber: number;
  tableId: string;
  occurredAt: string;
}

const tableLabel = (number: number) => String(number).padStart(2, '0');
const time = new Intl.DateTimeFormat('es-PE', {hour: '2-digit', minute: '2-digit'});

function revoke(token: string) {
  return fetch('/api/staff/auth/session', {method: 'DELETE', headers: {Authorization: 'Bearer ' + token}}).catch(() => {});
}

interface StaffTable { id: string; session: {id: string} | null }
interface StaffOrder { id: string; diningSessionId: string }

class StaffSessionExpired extends Error {}

async function readStaff<T>(path: string, token: string, signal: AbortSignal): Promise<T> {
  const response = await fetch('/api/staff' + path, {
    headers: {Authorization: 'Bearer ' + token}, cache: 'no-store', signal,
  });
  if (response.status === 401) throw new StaffSessionExpired();
  if (!response.ok) throw new Error('Staff request failed');
  return response.json() as Promise<T>;
}

async function readOrderSessions(tableId: string, orderIds: Set<string>, token: string, signal: AbortSignal) {
  const found = new Map<string, string>();
  let cursor: string | null = null;
  do {
    const page: {data: StaffOrder[]; next: string | null} = await readStaff(
      '/tables/' + encodeURIComponent(tableId) + '/orders' + (cursor ? '?after=' + encodeURIComponent(cursor) : ''),
      token, signal,
    );
    for (const order of page.data) if (orderIds.has(order.id)) found.set(order.id, order.diningSessionId);
    cursor = page.next;
  } while (cursor && found.size < orderIds.size);
  return found;
}

export function TableKitchenNotices({tables}: {tables: AdminTable[]}) {
  const [token, setToken] = useState('');
  const [notices, setNotices] = useState<ReadyNotice[] | null>(null);
  const [latest, setLatest] = useState<ReadyNotice | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lastSeen = useRef<Set<string> | null>(null);
  const sessionByOrder = useRef(new Map<string, string>());

  useEffect(() => {
    if (token) return () => { void revoke(token); };
  }, [token]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const [{data}, {data: staffTables}] = await Promise.all([
          readStaff<{data: ReadyNotice[]}>('/notifications', token, controller.signal),
          readStaff<{data: StaffTable[]}>('/tables', token, controller.signal),
        ]);
        const active = new Map(staffTables.flatMap(table => table.session ? [[table.id, table.session.id] as const] : []));
        const missing = new Map<string, Set<string>>();
        for (const notice of data) {
          if (!active.has(notice.tableId) || sessionByOrder.current.has(notice.orderId)) continue;
          const orderIds = missing.get(notice.tableId) ?? new Set<string>();
          orderIds.add(notice.orderId);
          missing.set(notice.tableId, orderIds);
        }
        const lookups = await Promise.all([...missing].map(([id, orderIds]) =>
          readOrderSessions(id, orderIds, token, controller.signal),
        ));
        if (controller.signal.aborted) return;
        for (const found of lookups) for (const [id, sessionId] of found) sessionByOrder.current.set(id, sessionId);
        const visible = data.filter(notice => {
          const sessionId = active.get(notice.tableId);
          return sessionId !== undefined && sessionByOrder.current.get(notice.orderId) === sessionId;
        });
        const visibleIds = new Set(visible.map(notice => notice.eventId));
        const seen = lastSeen.current;
        const newest = seen ? visible.find(notice => !seen.has(notice.eventId)) : undefined;
        setLatest(previous => newest ?? (previous && visibleIds.has(previous.eventId) ? previous : null));
        lastSeen.current = visibleIds;
        setNotices(visible.slice(0, 5));
        setError('');
      } catch (reason) {
        if (controller.signal.aborted) return;
        if (reason instanceof StaffSessionExpired) {
          setToken('');
          setNotices(null);
          setLatest(null);
          setError('La sesión de mozos venció. Vuelve a activar los avisos.');
          return;
        }
        setError('No se pudo actualizar los avisos. Se reintentará automáticamente.');
      }
      if (!controller.signal.aborted) timer = setTimeout(() => void refresh(), 5000);
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [token, tables]);

  async function activate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const key = String(new FormData(form).get('key') ?? '').trim();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/staff/auth/session', {
        method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({key}),
      });
      if (response.status === 401) throw new Error('La clave de mozos es incorrecta.');
      if (!response.ok) throw new Error('No se pudo activar los avisos.');
      const session = await response.json() as {token: string};
      form.reset();
      lastSeen.current = null;
      sessionByOrder.current.clear();
      setToken(session.token);
    } catch (reason) {
      setError(reason instanceof Error && reason.message === 'La clave de mozos es incorrecta.' ? reason.message : 'No se pudo activar los avisos de cocina. Inténtalo de nuevo.');
    } finally { setBusy(false); }
  }

  return <section className="admin-kitchen-notices" aria-labelledby="admin-kitchen-title">
    <h2 id="admin-kitchen-title"><Bell size={21} aria-hidden="true" /> Avisos de cocina</h2>
    {!token ? <form onSubmit={event => void activate(event)}>
      <label htmlFor="admin-staff-key">Clave de mozos</label>
      <div className="table-admin-inline"><Input id="admin-staff-key" name="key" type="password" autoComplete="off" minLength={32} maxLength={128} required /><Button disabled={busy}>{busy ? 'Activando…' : 'Activar avisos'}</Button></div>
    </form> : <>
      {!notices && !error && <p role="status">Cargando avisos…</p>}
      {notices?.length === 0 && <p>Aún no hay pedidos listos.</p>}
      {!!notices?.length && <ul>
        {notices.map(notice => <li key={notice.eventId}><strong>Mesa {tableLabel(notice.tableNumber)}</strong><span>Pedido {notice.orderId.slice(0, 8)} · Listo para servir</span><time dateTime={notice.occurredAt}>{time.format(new Date(notice.occurredAt))}</time></li>)}
      </ul>}
      <Button variant="ghost" onClick={() => {setToken(''); setNotices(null); setLatest(null); setError('');}}>Desactivar avisos</Button>
    </>}
    {error && <p role="alert">{error}</p>}
    {latest && <div className="admin-kitchen-alert"><p role="status"><Bell size={20} aria-hidden="true" /> <strong>Mesa {tableLabel(latest.tableNumber)} · Pedido listo para servir</strong></p><Button variant="outline" size="small" onClick={() => setLatest(null)}>Cerrar aviso</Button></div>}
  </section>;
}
