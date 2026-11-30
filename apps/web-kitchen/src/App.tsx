import { useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode } from 'react';
import { Bell,Check,ChefHat,Clock3,Flame,LockKeyhole,LogOut,RefreshCw,Volume2,VolumeX,Wifi,WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { elapsed,kitchenRequest,type Ticket } from './api';
import { useKitchen } from './use-kitchen';
const labels={PENDING:'Por preparar',PREPARING:'En preparación',READY:'Listos para servir'};
function Brand(){return <a href="/" className="brand" aria-label="Saborfusión Restaurant, cocina"><span>Saborfusión</span><small>Restaurant</small></a>;}
type DishRenderer=(item:Ticket['items'][number])=>ReactNode;
function TicketCard({ticket,disabled,busy,change,now,renderDish}:{ticket:Ticket;disabled:boolean;busy:boolean;change:(ticket:Ticket,action:'start'|'ready')=>Promise<void>;now:number;renderDish?:DishRenderer}){
 const minutes=elapsed(ticket.orderedAt,now);
 return <article className={'kitchen-ticket status-'+ticket.status.toLowerCase()} aria-label={`Pedido ${ticket.id}`} data-testid={'ticket-'+ticket.id}>
  <header><div><span className="eyebrow">{ticket.fulfillment==='TAKEAWAY'?'Para llevar':'Consumo en mesa'}</span><h3>Mesa {String(ticket.tableNumber).padStart(2,'0')}</h3></div><span className={'elapsed'+(minutes>=20?' elapsed-long':'')}><Clock3 size={14} aria-hidden="true"/>{minutes} min</span></header>
  <div className="ticket-number"><span>Pedido #{ticket.id.slice(0,8).toUpperCase()}</span><time dateTime={ticket.orderedAt}>{new Date(ticket.orderedAt).toLocaleTimeString('es-PE',{hour:'2-digit',minute:'2-digit'})}</time></div>
  <ul className="ticket-items">{ticket.items.map(item=><li key={item.productId}>{renderDish&&<div className="kitchen-dish-photo">{renderDish(item)}</div>}<div className="kitchen-dish-detail"><strong><span className="item-quantity">{item.quantity} ×</span> {item.name}</strong>{item.notes&&<p className="item-notes"><span>Así lo quiere el cliente</span>{item.notes}</p>}</div></li>)}</ul>
  {ticket.notes&&<div className="ticket-general-notes"><strong>Nota del pedido</strong><p>{ticket.notes}</p></div>}
  <footer>{ticket.status==='READY'?<p className="ready-label"><Check size={18} aria-hidden="true"/>Listo para servir</p>:<Button disabled={disabled||busy} onClick={()=>void change(ticket,ticket.status==='PENDING'?'start':'ready')}>{busy?<RefreshCw size={17} className="spin" aria-hidden="true"/>:ticket.status==='PENDING'?<Flame size={17} aria-hidden="true"/>:<Check size={17} aria-hidden="true"/>}{busy?'Confirmando…':ticket.status==='PENDING'?'Iniciar preparación':'Marcar como listo'}</Button>}<details><summary>Identificador completo</summary><code>{ticket.id}</code></details></footer>
 </article>;
}
export function Board({token,onExit,renderDish,brand}:{token:string;onExit:()=>void;renderDish?:DishRenderer;brand?:ReactNode}){
 const [announcement,setAnnouncement]=useState('');const [sound,setSound]=useState(false);const audio=useRef<AudioContext|null>(null);const [now,setNow]=useState(Date.now());const [filter,setFilter]=useState('ALL');
 const notify=useCallback((count:number)=>{
  setAnnouncement(`${count===1?'Nuevo pedido recibido':`${count} nuevos pedidos recibidos`}. Revisa la columna Por preparar.`);
  if(audio.current?.state==='running'){const tone=audio.current.createOscillator();const gain=audio.current.createGain();tone.connect(gain);gain.connect(audio.current.destination);tone.frequency.value=660;gain.gain.setValueAtTime(.12,audio.current.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audio.current.currentTime+.35);tone.start();tone.stop(audio.current.currentTime+.35);}
 },[]);
 const kitchen=useKitchen(token,onExit,notify);
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),15000);return()=>{clearInterval(timer);void audio.current?.close();};},[]);
 async function toggleSound(){
  if(sound){await audio.current?.suspend();setSound(false);return;}
  try{if(!audio.current)audio.current=new AudioContext();await audio.current.resume();setSound(true);setAnnouncement('Aviso sonoro activado.');}catch{setAnnouncement('El navegador no permite activar el sonido. Las alertas visuales siguen disponibles.');}
 }
 const {snapshot,connected,loading,error,busy,sync,change}=kitchen;
 const live=connected&&snapshot.sourceAvailable;const total=snapshot.data.length;
 async function logout(){try{await kitchenRequest('/auth/session',token,'DELETE');}finally{onExit();}}
 return <><header className="kitchen-header">{brand??<Brand/>}<div className={'connection '+(live?'is-live':'')} role="status">{live?<Wifi size={16} aria-hidden="true"/>:<WifiOff size={16} aria-hidden="true"/>}<strong>{live?'En vivo':connected?'Pedidos sin sincronizar':'Reconectando'}</strong><span>Acceso de cocina</span></div><div className="header-actions"><Button variant="outline" onClick={()=>void toggleSound()} aria-pressed={sound} aria-label={sound?'Desactivar aviso sonoro':'Activar aviso sonoro'}>{sound?<Volume2 size={18}/>:<VolumeX size={18}/>}<span>Sonido {sound?'activo':'apagado'}</span></Button><Button variant="ghost" aria-label="Cerrar acceso" onClick={()=>void logout()}><LogOut size={18} aria-hidden="true"/><span>Cerrar acceso</span></Button></div></header>
 <main id="kitchen-main" className="kitchen-main"><section className="board-heading"><div><span className="eyebrow"><ChefHat size={16} aria-hidden="true"/>El ritmo de nuestra cocina</span><h1>En el <em>pase.</em></h1><p>Cada detalle cuenta. Cada plato, a su tiempo.</p></div><div className="board-summary"><strong>{String(total).padStart(2,'0')}</strong><span>{total===1?'pedido activo':'pedidos activos'}</span><Button variant="outline" onClick={()=>void sync()}><RefreshCw size={16} aria-hidden="true"/>Sincronizar</Button></div></section>
 <div role="status" aria-live="polite" aria-atomic="true" className={announcement?'new-order-notice':'sr-only'}>{announcement&&<Bell size={18} aria-hidden="true"/>}{announcement}</div>
 {error&&<p role="alert" className="kitchen-warning">{error}</p>}
 {!snapshot.sourceAvailable&&!loading&&<p className="kitchen-warning">Mostrando la última información disponible. Las acciones se habilitarán después de sincronizar con pedidos.</p>}
 {!snapshot.brokerConnected&&!loading&&<p className="sync-note">RabbitMQ está reconectando. Se mantiene la recuperación periódica por HTTP.</p>}
 <nav className="kitchen-filters" aria-label="Filtrar tickets">{(['ALL','PENDING','PREPARING','READY'] as const).map(status=><Button variant="ghost" key={status} aria-pressed={filter===status} onClick={()=>setFilter(status)}>{status==='ALL'?'Todos':labels[status]}<span>{status==='ALL'?total:snapshot.data.filter(ticket=>ticket.status===status).length}</span></Button>)}</nav>
 {loading?<div className="kitchen-empty" role="status"><RefreshCw className="spin" size={28} aria-hidden="true"/><h2>Recuperando el pase…</h2><p>Consultando los tickets guardados.</p></div>:total===0?<div className="kitchen-empty"><ChefHat size={42} strokeWidth={1} aria-hidden="true"/><h2>Todo listo para empezar.</h2><p>Los nuevos pedidos aparecerán aquí automáticamente.</p></div>:<div className={'kitchen-columns'+(filter!=='ALL'?' single-column':'')}>{(['PENDING','PREPARING','READY'] as const).filter(status=>filter==='ALL'||filter===status).map(status=><section className="kitchen-column" aria-labelledby={'column-'+status} key={status}><header><span className="column-indicator"/><h2 id={'column-'+status}>{labels[status]}</h2><span className="column-count">{snapshot.data.filter(ticket=>ticket.status===status).length}</span></header><div className="column-tickets">{snapshot.data.filter(ticket=>ticket.status===status).map(ticket=><TicketCard key={ticket.id} ticket={ticket} disabled={!live} busy={busy.includes(ticket.id)} change={change} now={now} renderDish={renderDish}/>)}{!snapshot.data.some(ticket=>ticket.status===status)&&<p className="column-empty">{status==='PENDING'?'Sin pedidos pendientes':status==='PREPARING'?'Sin preparaciones en curso':'El próximo plato está en camino'}</p>}</div></section>)}</div>}
 <footer className="board-footer"><span>Saborfusión Restaurant · Pase de cocina</span><span>{snapshot.lastSync?'Última sincronización '+new Date(snapshot.lastSync).toLocaleTimeString('es-PE'):'Esperando sincronización'} · Los tiempos indican antigüedad del pedido.</span></footer></main></>;
}
export default function App(){
 const [token,setToken]=useState<string|null>(null);const [key,setKey]=useState('');const [error,setError]=useState('');const [busy,setBusy]=useState(false);
 const exit=useCallback(()=>{setToken(null);setKey('');setError('Acceso cerrado o vencido. Identifícate para recuperar los tickets.');},[]);
 async function login(event:FormEvent){event.preventDefault();setBusy(true);setError('');try{const result=await kitchenRequest<{token:string}>('/auth/session',undefined,'POST',{key});setKey('');setToken(result.token);}catch(cause){setError(cause instanceof Error?cause.message:'No se pudo acceder');}finally{setBusy(false);}}
 if(token)return <Board token={token} onExit={exit}/>;
 return <main className="kitchen-login"><Brand/><div className="login-editorial"><span className="eyebrow">Reservado para nuestro equipo</span><h1>La cocina es<br/>nuestro <em>corazón.</em></h1><p>Un pase ordenado. El cuidado de siempre.</p></div><form onSubmit={event=>void login(event)}><LockKeyhole size={25} strokeWidth={1.5} aria-hidden="true"/><h2>Acceso a cocina</h2><p>Introduce la clave de personal para recuperar los pedidos del restaurante.</p><label htmlFor="kitchen-key">Clave de acceso del personal</label><Input id="kitchen-key" type="password" autoComplete="off" required minLength={32} maxLength={128} value={key} onChange={event=>setKey(event.target.value)}/><Button disabled={busy}>{busy?'Verificando…':'Entrar al pase'}</Button>{error&&<p role="alert">{error}</p>}<small>Las credenciales se conservan solo en memoria. Cierra el acceso al terminar el turno.</small></form><footer>Saborfusión Restaurant · Hecho con cuidado.</footer></main>;
}
