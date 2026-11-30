import { paymentMethodLabel } from '@/billing/payment-methods';
import {RestaurantBrand} from '@/components/restaurant-brand';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {StaffReceipt} from '@/billing/staff-receipt';
import {billingMoney} from '@/billing/api';
import {paymentMethods} from '@/cashier/model';
import { StaffAttention } from '@/feedback/attention';
import { StaffAccount } from '@/accounts/account';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Bell, Check, ChevronRight, CircleAlert, LogOut, RefreshCw, Users, Volume2 } from 'lucide-react';
import { io } from 'socket.io-client';
import { realtimeBaseUrl } from '@/lib/api';
import '@fontsource/dm-sans/latin-400.css';
import '@fontsource/dm-sans/latin-700.css';
import '@fontsource/playfair-display/latin-600.css';
import { getOrders, getPayments, message, request, StaffError, type Order, type Page, type ReadyNotice, type Session, type Table } from './api';
import './styles.css';
import { formatCents, priceToCents } from '@/lib/money';
import type { PaymentRequest } from '@/orders/api';
import { StaffDocuments } from '@/billing/staff-documents';

const labels: Record<Order['status'], string> = {
  PENDING: 'Pendiente', ACCEPTED: 'Aceptado', PREPARING: 'En preparación', READY: 'Listo', DELIVERED: 'Entregado', CANCELLED: 'Cancelado',
};
const time = (value: string) => new Intl.DateTimeFormat('es-PE', {hour: '2-digit', minute: '2-digit',timeZone: 'America/Lima'}).format(new Date(value));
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

export default function WaiterPanel({initialSession,onAccessClosed}:{initialSession?:Session;onAccessClosed?:()=>void} = {}) {
  useEffect(()=>{if(!initialSession&&window.location.pathname!=='/mozo')window.history.replaceState(null,'','/mozo');},[initialSession]);
  const [session, setSession] = useState<Session | null>(initialSession ?? null);
  useEffect(()=>{if(initialSession&&!session)onAccessClosed?.();},[initialSession,session,onAccessClosed]);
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

  if(initialSession&&!session)return null;
  const reduceMotion=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches??false;
  return <div className="shell waiter-app">
    <video className="waiter-backdrop" autoPlay={!reduceMotion} loop muted playsInline poster="/images/hero-dining.jpg" aria-hidden="true"><source src="/images/videos/portada2.mp4" type="video/mp4"/></video>
    <header className="top"><a href="/" className="brand" aria-label="Volver a la carta"><RestaurantBrand/></a>
      {session && <button className="subtle" type="button" onClick={() => void signOut()} disabled={pending}><LogOut size={17} aria-hidden="true"/> Salir</button>}
    </header>
    {session ? <Dashboard token={session.token} expire={expire} error={error}/> :
      <main className="login">
        <div className="login-icon"><Users aria-hidden="true"/></div>
        <h1>Panel del mozo</h1>
        <form onSubmit={signIn}>
          <label htmlFor="key">Clave de acceso del mozo</label>
          <input id="key" name="key" type="password" required minLength={32} maxLength={128} autoComplete="off"/>
          <button className="primary" disabled={pending}>{pending ? 'Ingresando…' : 'Ingresar'}</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}
      </main>}
  </div>;
}

function Dashboard({token, expire, error}: {token: string; expire: () => void; error: string}) {
  const [selected, setSelected] = useState('');
  const [tab,setTab]=useState('Mesas'),[attentionCount,setAttentionCount]=useState(0);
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
  useEffect(()=>{if(!announcement)return;const timer=setTimeout(()=>setAnnouncement(''),10000);return()=>clearTimeout(timer);},[announcement]);
  const audio = useRef<AudioContext | null>(null);
  const seen = useRef(new Set<string>());
  const historyLoaded=useRef(false);
  const soundEnabled=useRef(false);
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  const tables = useResource(useCallback((signal: AbortSignal) => request<{data: Table[]}>('/tables', token, {signal}), [token]), revision, expire);
  const signal=useCallback((key:string,text:string,kind:'kitchen'|'client')=>{
    if(seen.current.has(key))return;seen.current.add(key);setAnnouncement(text);
    const context=audio.current;if(!soundEnabled.current||!context)return;
    void context.resume().then(()=>{if(soundEnabled.current&&context.state==='running')playNotice(context,kind);}).catch(()=>setSoundError('Pulsa Activar sonido para recuperar el audio.'));
  },[]);
  const attentionArrived=useCallback((row:{id:string;tableNumber:number})=>{const text='Cliente solicita atenci\u00f3n en mesa '+tableNumber(row.tableNumber);setAnnouncement(text);signal('attention:'+row.id,text,'client');},[signal]);
  const merge = useCallback((incoming: ReadyNotice[]) => {

    setNotices(previous => {
      const merged = new Map(previous.map(notice => [notice.eventId, notice]));
      for (const notice of incoming) merged.set(notice.eventId, notice);
      return [...merged.values()].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function loadHistory() {
      try {
        const page:Page<ReadyNotice>=await request('/notifications',token,{signal:controller.signal});
        if(controller.signal.aborted)return;
        for(const notice of page.data){if(historyLoaded.current)signal(notice.eventId,'Cocina avis\u00f3 para mesa '+tableNumber(notice.tableNumber),'kitchen');else seen.current.add(notice.eventId);}
        historyLoaded.current=true;setNotices(page.data);setCursor(page.next);
        setNoticeError('');
      } catch (reason) {
        if (controller.signal.aborted) return;
        if (reason instanceof StaffError && reason.status === 401) expire();
        else setNoticeError(message(reason));
      } finally { if (!controller.signal.aborted) setNoticeLoading(false); }
    }
    void loadHistory();
    return () => controller.abort();
  }, [token, revision, expire, signal]);

  useEffect(() => {
    const socket = io(realtimeBaseUrl || undefined, {path: '/staff/socket.io', transports: ['websocket'], auth: {token}});
    socket.on('connect', () => {setConnection('live'); refresh();});
    socket.on('disconnect', () => {setConnection('offline'); refresh();});
    socket.on('connect_error', () => setConnection('offline'));
    socket.on('staff.ready', (notice: ReadyNotice) => {
      merge([notice]);signal(notice.eventId,'Pedido listo para mesa '+tableNumber(notice.tableNumber),'kitchen');
      refresh();
    });
    socket.on('staff.attention.changed', (event:{eventId:string;id?:string;version:number})=>{if(event.version===0)signal('attention:'+(event.id??event.eventId),'Nueva llamada de un cliente.','client');refresh();});
    socket.on('staff.delivered', refresh);
    socket.on('staff.tables-changed',refresh);
    const interval = window.setInterval(refresh, 15_000);
    return () => {socket.removeAllListeners(); socket.disconnect(); window.clearInterval(interval);};
  }, [token, refresh, merge,signal]);

  useEffect(() => () => {const context = audio.current; if (context) void context.close().catch(() => {});}, []);

  async function toggleSound() {
    setSoundError('');
    try {
      const context = audio.current ?? new AudioContext();
      audio.current = context;
      if (sound) await context.suspend();
      else await context.resume();
      soundEnabled.current=!sound;setSound(!sound);if(!sound)playNotice(context,'client');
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
  const table = allTables.find(entry => entry.id === selected);
  const selectTable=(id:string)=>{setTab('Mesas');setSelected(id);};
  return <main className="dashboard">
    <section className="title">
      <div><h1>Panel del mozo</h1><p>Cada mesa, cada encuentro. Atención con todos los detalles.</p></div>
      <div className="tools">
        <span role="status" className={'connection ' + connection}><i/>{connection === 'live' ? 'En vivo' : connection === 'offline' ? 'Conexión perdida' : 'Conectando…'}</span>
        <button type="button" className="subtle" onClick={() => void toggleSound()} aria-pressed={sound}><Volume2 size={17} aria-hidden="true"/>{sound ? 'Silenciar avisos' : 'Activar sonido'}</button>
        <button type="button" className="subtle icon" aria-label="Actualizar" onClick={refresh}><RefreshCw size={17} aria-hidden="true"/></button>
      </div>
    </section>
    {error && <p className="error" role="alert">{error}</p>}
    {connection === 'offline' && <p className="warning"><CircleAlert size={17} aria-hidden="true"/> Los avisos se sincronizarán cuando vuelva la conexión en vivo.</p>}
    {soundError && <p className="error" role="alert">{soundError}</p>}
    {announcement&&<div className="waiter-announcement" role="status"><Bell size={18}/><span>{announcement}</span><button type="button" className="subtle" onClick={()=>setAnnouncement('')}>Cerrar aviso</button></div>}
    <nav className="waiter-tabs" aria-label="Espacios del mozo">{['Mesas','Avisos de cocina','Llamadas de clientes'].map(name=><button type="button" key={name} aria-pressed={tab===name} onClick={()=>setTab(name)}>{name}<b>{name==='Mesas'?allTables.filter(t=>t.session).length:name==='Avisos de cocina'?notices.length:attentionCount}</b></button>)}</nav>
    <div hidden={tab!=='Llamadas de clientes'}><StaffAttention token={token} expire={expire} onCount={setAttentionCount} onNew={attentionArrived} onTable={number=>{const entry=allTables.find(t=>t.number===number);if(entry)selectTable(entry.id);}}/></div>
    <div className="layout">
      <div className="operations" hidden={tab!=='Mesas'}>
        <section className="panel" aria-labelledby="table-title">
          <div className="panel-title"><h2 id="table-title">Mesas</h2><span>{allTables.length ? allTables.length + ' registradas' : ''}</span></div>
          {tables.error && <p className="error" role="alert">{tables.error}</p>}
          {!tables.data && !tables.error && <p className="empty" role="status">Cargando mesas…</p>}
          {tables.data && !allTables.length && <p className="empty">Todavía no hay mesas registradas.</p>}
          <div className="tables">
            {allTables.map(entry => <button type="button" className="table" key={entry.id} aria-pressed={entry.id === selected} onClick={() => selectTable(entry.id)}>
              <span className="table-label">Mesa {tableNumber(entry.number)}</span>
              <span className="capacity"><Users size={14} aria-hidden="true"/>{entry.capacity} personas</span>
              {entry.session&&<span className="waiter-arrival">Llegaron {time(entry.session.openedAt)}</span>}{entry.session?.guestCount&&<span className="guest-count">{entry.session.guestCount} en mesa</span>}
              <span className={'state ' + (entry.session && entry.active ? 'occupied' : '')}>{!entry.active ? 'Inactiva' : entry.status === 'OUT_OF_SERVICE' ? 'Fuera de servicio' : entry.session ? 'Consumiendo' : 'Libre'}</span>
            </button>)}
          </div>
        </section>
        <Dialog open={!!table} onOpenChange={open=>{if(!open)setSelected('');}}><DialogContent className="waiter-dialog"><DialogTitle>{table?'Mesa '+tableNumber(table.number):'Detalle de mesa'}</DialogTitle><DialogDescription>Pedidos, pagos y atención de la visita. Horario de Lima.</DialogDescription>{table&&<Orders key={table.id} table={table} token={token} revision={revision} refresh={refresh} expire={expire} disabled={connection !== 'live'||Boolean(tables.error)}/>}</DialogContent></Dialog>
      </div>
      <aside hidden={tab!=='Avisos de cocina'} className="panel notices" aria-labelledby="notice-title">
        <div className="panel-title"><h2 id="notice-title"><Bell size={22} aria-hidden="true"/> Avisos de cocina</h2></div>
        {noticeError && <p className="error" role="alert">{noticeError}</p>}
        {noticeLoading ? <p className="empty" role="status">Cargando avisos…</p> : !notices.length && !noticeError && <p className="empty">Aún no hay pedidos listos.</p>}
        <ul>
          {notices.map(notice => {
            const destination = allTables.find(entry => entry.id === notice.tableId);
            const content = <><span><strong>Mesa {tableNumber(notice.tableNumber)}</strong><small>Cocina avisó · {notice.orderId.slice(0, 8)}</small></span><time dateTime={notice.occurredAt}>{time(notice.occurredAt)}</time></>;
            return <li key={notice.eventId}>{destination ? <button type="button" onClick={() => selectTable(destination.id)}>{content}<ChevronRight size={16} aria-hidden="true"/></button> : <div>{content}</div>}<button type="button" className="subtle" aria-label={'Descartar aviso '+notice.orderId.slice(0,8)} onClick={()=>void request('/notifications/'+notice.eventId,token,{method:'DELETE'}).then(refresh).catch(e=>setNoticeError(message(e)))}>Descartar</button></li>;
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
  const [guestCount,setGuestCount]=useState(String(table.session?.guestCount??Math.min(2,table.capacity)));
  const [showHistory,setShowHistory]=useState(false);
  const orders = useResource(useCallback((signal: AbortSignal) => getOrders(table.id, token, signal), [table.id, token]), revision, expire);
  const payments=useResource(useCallback((signal:AbortSignal)=>getPayments(table.id,token,signal),[table.id,token]),revision,expire);
  const pendingPayments=(payments.data?.data??[]).filter(payment=>payment.diningSessionId===table.session?.id);
  const closeBlocked=disabled||!!pending||!!orders.error||!orders.data||!!payments.error||!payments.data||pendingPayments.length>0;
  const currentOrders=(orders.data??[]).filter(order=>order.diningSessionId===table.session?.id);
  const history=(orders.data??[]).filter(order=>order.diningSessionId!==table.session?.id);
  const amountsKnown=currentOrders.every(order=>order.totalCents!==undefined&&order.paidCents!==undefined);
  const visitTotal=currentOrders.reduce((sum,order)=>sum+BigInt(order.totalCents??'0'),0n);
  const visitPaid=currentOrders.reduce((sum,order)=>sum+BigInt(order.paidCents??'0'),0n);
  const methods=[...new Set(currentOrders.flatMap(order=>order.payments??[]).map(p=>p.method))];
  const unfinished=currentOrders.filter(order=>!['DELIVERED','CANCELLED'].includes(delivered.includes(order.id)?'DELIVERED':order.status));
  const visibleOrders=showHistory?history:currentOrders;
  async function sessionAction(action:'open'|'close'){
    if(pending||disabled)return;
    const count=Number(guestCount);
    if(action==='open'&&(!Number.isInteger(count)||count<1||count>table.capacity)){setError('Indica una cantidad válida de personas para esta mesa.');return;}
    setPending(action);setError('');setSuccess('');
    try{
      if(action==='open')await request(table.session?`/tables/${table.id}/sessions/${table.session.id}/guests`:'/tables/'+table.id+'/sessions',token,{method:table.session?'PATCH':'POST',body:JSON.stringify({guestCount:count})});
      else if(table.session)await request(`/tables/${table.id}/sessions/${table.session.id}/close`,token,{method:'POST'});
      setSuccess(action==='open'?`Mesa ${tableNumber(table.number)} registrada con ${count} personas.`:`Mesa ${tableNumber(table.number)} cerrada.`);setShowHistory(false);
    }catch(reason){if(reason instanceof StaffError&&reason.status===401)expire();else setError(message(reason));}
    finally{setPending('');setConfirm('');refresh();}
  }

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
    {table.session&&<div className="waiter-visit-summary"><div><span>Llegada</span><strong>{time(table.session.openedAt)}</strong><small>{new Date(table.session.openedAt).toLocaleDateString('es-PE',{timeZone:'America/Lima'})}</small></div><div><span>Pedidos</span><strong>{currentOrders.length}</strong></div><div><span>Consumo registrado</span><strong>{amountsKnown?billingMoney(visitTotal.toString()):'Sin sincronizar'}</strong></div><div><span>Pagado de demostración</span><strong>{amountsKnown?billingMoney(visitPaid.toString()):'Sin sincronizar'}</strong><small>{methods.length?paymentMethods(methods):'Sin pagos acreditados'}</small></div></div>}
    {payments.error&&<p className="error" role="alert">No se pudieron consultar los pagos: {payments.error}</p>}
    {pendingPayments.length>0&&<section className="pending-payments" aria-label="Pagos pendientes"><h3>Pagos pendientes</h3><p>Registro de demostración. Confirma el efectivo únicamente después de recibirlo.</p>{pendingPayments.map(payment=><CashPayment key={payment.id} payment={payment} token={token} disabled={disabled} refresh={refresh} expire={expire}/>)}</section>}
    {(orders.error || error) && <p className="error" role="alert">{error || orders.error}</p>}
    {success && <p className="success" role="status"><Check size={17} aria-hidden="true"/>{success}</p>}
    {!orders.data && !orders.error && <p className="empty" role="status">Cargando pedidos…</p>}
    {orders.data&&<div className="order-view"><button className="subtle" type="button" aria-pressed={!showHistory} onClick={()=>setShowHistory(false)}>Visita actual ({currentOrders.length})</button><button className="subtle" type="button" aria-pressed={showHistory} onClick={()=>setShowHistory(true)}>Pedidos anteriores ({history.length})</button></div>}
    {orders.data&&visibleOrders.length===0&&<p className="empty">{showHistory?'No hay pedidos anteriores.':table.session?'Esta visita aún no tiene pedidos.':'Registra los comensales cuando lleguen. El QR se gestiona desde Administración.'}</p>}
    <div className="order-list">
      {visibleOrders.map(order => {
        const status = delivered.includes(order.id) ? 'DELIVERED' : order.status;
        return <article className="order" key={order.id}>
          <header><div><strong>Pedido {order.id.slice(0, 8)}</strong><small><time dateTime={order.createdAt}>{time(order.createdAt)}</time>{table.session?.id === order.diningSessionId ? ' · Sesión actual' : ''}</small></div><span className={'state ' + status.toLowerCase()}>{labels[status]}</span></header>
          <ul>{order.items.map(item => <li key={item.productId}><strong>{item.quantity} × {item.name}</strong>{item.notes && <small>{item.notes}</small>}</li>)}</ul>
          {order.notes && <p className="notes"><strong>Observaciones</strong> {order.notes}</p>}
          <div className="waiter-order-money"><strong>{order.totalCents===undefined?'Importe por sincronizar':billingMoney(order.totalCents)}</strong><span>{order.payments?.length?paymentMethods(order.payments.map(p=>p.method)):'Sin pago acreditado'}</span></div>
          {order.payments?.map(p=><p className="waiter-payment" key={p.method}>{paymentMethods([p.method])}<strong>{billingMoney(p.amountCents)}</strong></p>)}
          {order.documents?.filter(d=>d.kind!=='PREBILL').map(document=><StaffReceipt key={document.id} document={document} token={token} expire={expire}/>)}
          {order.documents?.length===0&&<small>Sin comprobante emitido.</small>}

          {!showHistory&&status === 'READY' && (confirm === order.id ?
            <div className="actions"><button type="button" className="primary" disabled={disabled || !!pending || !!orders.error} onClick={() => void deliver(order.id)}>{pending ? 'Confirmando…' : 'Confirmar entrega'}</button><button type="button" className="subtle" disabled={!!pending} onClick={() => setConfirm('')}>Cancelar</button></div> :
            <button type="button" className="primary" disabled={disabled || !!pending || !!orders.error} onClick={() => setConfirm(order.id)}>Marcar entregado</button>)}
        </article>;
      })}
    </div>
    <section className="session-controls" aria-label={'Atención de mesa '+tableNumber(table.number)}>
      {table.session?<>
        <p>{table.session.guestCount?`${table.session.guestCount} personas en esta visita`:'Cantidad de personas no registrada en esta sesión anterior.'}</p>
        <StaffAccount tableId={table.id} visitId={table.session.id} token={token} expire={expire}/><StaffDocuments key={table.session.id} tableId={table.id} visitId={table.session.id} token={token} expire={expire}/>
        {unfinished.length>0&&<p className="warning" role="status">{unfinished.length} {unfinished.length===1?'pedido pendiente por atender':'pedidos pendientes por atender'}. Completa las entregas antes de cerrar.</p>}
        {pendingPayments.length>0&&<p className="warning" role="status">Hay pagos pendientes en esta visita. Resuélvelos antes de cerrar.</p>}
        {confirm==='close-table'?<div className="actions"><p>¿Cerrar esta visita y liberar la mesa?</p><button className="primary" type="button" disabled={closeBlocked||unfinished.length>0} onClick={()=>void sessionAction('close')}>Confirmar cierre de mesa</button><button className="subtle" type="button" disabled={!!pending} onClick={()=>setConfirm('')}>Volver</button></div>:<button className="subtle" type="button" disabled={closeBlocked||unfinished.length>0} onClick={()=>{setError('');setConfirm('close-table');}}>Cerrar mesa</button>}
      </>:null}
      <form onSubmit={event=>{event.preventDefault();void sessionAction('open');}}>
        <label htmlFor={'guests-'+table.id}>Personas en mesa {tableNumber(table.number)}</label>
        <div className="session-open"><input id={'guests-'+table.id} type="number" min={1} max={table.capacity} required value={guestCount} onChange={event=>setGuestCount(event.target.value)}/><button className="primary" disabled={disabled||!!pending||!table.active||table.status==='OUT_OF_SERVICE'||table.qrActive===false}>{pending==='open'?'Guardando...':table.session?'Actualizar comensales':'Registrar comensales'}</button></div><small>Capacidad máxima: {table.capacity} personas. El QR lo enciende o apaga Administración.</small>{table.qrActive===false&&<p role="status">Administración debe encender el QR de esta mesa.</p>}
      </form>
    </section>
  </section>;
}

function CashPayment({payment,token,disabled,refresh,expire}:{payment:PaymentRequest;token:string;disabled:boolean;refresh:()=>void;expire:()=>void}){
  const [received,setReceived]=useState(`${Math.floor(payment.totalCents/100)}.${String(payment.totalCents%100).padStart(2,'0')}`);
  const [confirm,setConfirm]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  let cents=0;try{cents=priceToCents(received.trim().replace(',','.'));}catch{/* Invalid input keeps confirmation disabled. */}
  async function cash(){
    if(busy||disabled||cents<payment.totalCents)return;setBusy(true);setError('');
    try{await request('/checkouts/'+payment.id+'/confirm-cash',token,{method:'POST',body:JSON.stringify({receivedCents:cents})});refresh();}
    catch(cause){if(cause instanceof StaffError&&cause.status===401)expire();else setError(message(cause));}
    finally{setBusy(false);setConfirm(false);}
  }
  return <article className="order cash-request"><header><strong>Solicitud {payment.id.slice(0,8)}</strong><span className="state">{paymentMethodLabel(payment.method)}</span></header><ul>{payment.snapshot.items.map(item=><li key={item.productId}>{item.quantity} × {item.name}{item.notes&&<small>{item.notes}</small>}</li>)}</ul><p>Total a registrar: <strong>{formatCents(payment.totalCents)}</strong></p>{payment.method==='CASH'?<>
    <label htmlFor={'cash-'+payment.id}>Efectivo recibido en soles</label><input id={'cash-'+payment.id} inputMode="decimal" value={received} onChange={event=>{setReceived(event.target.value);setConfirm(false);}} disabled={busy||disabled}/>
    {cents>=payment.totalCents&&<p>Vuelto: <strong>{formatCents(cents-payment.totalCents)}</strong></p>}
    {confirm?<div className="actions"><p>¿Recibiste {formatCents(cents)}? Al confirmar se guardará el pago y el pedido se enviará a cocina.</p><button className="primary" disabled={disabled||busy||cents<payment.totalCents} onClick={()=>void cash()}>{busy?'Registrando…':'Confirmar efectivo recibido'}</button><button className="subtle" disabled={busy} onClick={()=>setConfirm(false)}>Volver</button></div>:<button className="primary" disabled={disabled||busy||cents<payment.totalCents} onClick={()=>setConfirm(true)}>Registrar efectivo</button>}
  </>:<p>El cliente debe completar la simulación digital desde su carta.</p>}{error&&<p className="error" role="alert">{error}</p>}</article>;
}

function playNotice(context: AudioContext,kind:'kitchen'|'client'='kitchen') {
  const cue = context.createOscillator();
  const gain = context.createGain();
  cue.frequency.setValueAtTime(kind==='client'?880:660, context.currentTime);
  cue.frequency.setValueAtTime(kind==='client'?1175:880, context.currentTime + 0.1);
  gain.gain.setValueAtTime(0.12, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.25);
  cue.connect(gain).connect(context.destination);
  cue.start(); cue.stop(context.currentTime + 0.25);
}
