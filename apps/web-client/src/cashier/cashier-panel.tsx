import { cashierPaymentMethods } from '@/billing/payment-methods';
import { useCallback,useEffect,useRef,useState,type FormEvent } from 'react';
import { Banknote,Check,ChevronRight,Clock3,Coins,CreditCard,Download,LogOut,Printer,ReceiptText,RefreshCw,Search,ShoppingBag,UtensilsCrossed,Volume2,VolumeX,Wifi,WifiOff } from 'lucide-react';
import { RestaurantBrand } from '@/components/restaurant-brand';
import { Dialog,DialogContent,DialogDescription,DialogTitle } from '@/components/ui/dialog';
import { billingMoney,billingRequest,BillingError,documentKey,openDocumentPdf,type DocumentDetail,type DocumentSummary } from '@/billing/api';
import { documentDate } from '@/billing/documents';
import { CashTicket } from './cash-ticket';
import { cashReceived,methodNames,paymentMethods,tableAmounts,tableLabels,tableState,type CashPayment,type CashItem } from './model';
import { useCashier } from './use-cashier';
import './styles.css';
const number=(n:number)=>String(n).padStart(2,'0');
function Items({items}:{items:CashItem[]}){return <ul className="cash-items">{items.map((item,index)=><li key={index}><b>{item.quantity}×</b><div>{item.name}{item.notes&&<small>{item.notes}</small>}</div></li>)}</ul>;}
function Waiting({since,now}:{since:string;now:number}){return <span className="cash-wait"><Clock3 size={14} aria-hidden="true"/>{Math.max(0,Math.floor((now-Date.parse(since))/60000))} min de espera</span>;}
export default function CashierPanel({token,onExit}:{token:string;onExit:()=>void}){
 const [tab,setTab]=useState('Pago en proceso'),[notice,setNotice]=useState(''),[error,setError]=useState(''),[sound,setSound]=useState(false),[selected,setSelected]=useState<CashPayment|null>(null),[busy,setBusy]=useState(false),[now,setNow]=useState(Date.now());
 const audio=useRef<AudioContext|null>(null);
 const notify=useCallback(()=>{setNotice('Hay nuevas selecciones por cobrar o pedidos listos para entregar.');if(audio.current?.state==='running'){const tone=audio.current.createOscillator(),gain=audio.current.createGain();tone.connect(gain);gain.connect(audio.current.destination);tone.frequency.value=660;gain.gain.setValueAtTime(.1,audio.current.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audio.current.currentTime+.3);tone.start();tone.stop(audio.current.currentTime+.3);}},[]);
 const {snapshot,live,error:syncError,sync}=useCashier(token,onExit,notify);
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),15000);return()=>{clearInterval(timer);void audio.current?.close();};},[]);
 const pending=snapshot?.data.flatMap(row=>row.pending)??[];
 const ready=snapshot?.data.flatMap(row=>row.orders.filter(o=>o.status==='READY'&&o.paid))??[];
 const pendingCents=pending.reduce((s,p)=>s+BigInt(p.totalCents),0n);
 useEffect(()=>{if(selected&&snapshot&&!pending.some(p=>p.id===selected.id)){setSelected(null);setNotice('La selección ya no está pendiente: pudo confirmarse desde otro panel o vencer. Revisa el estado antes de recibir dinero.');}},[snapshot,selected]);
 function fail(cause:unknown){setError(cause instanceof Error?cause.message:'No se pudo completar la operación.');if(cause instanceof BillingError&&cause.status===401)onExit();}
 async function toggleSound(){try{if(sound){await audio.current?.suspend();setSound(false);}else{audio.current??=new AudioContext();await audio.current.resume();setSound(true);setNotice('Aviso sonoro activado.');}}catch{setError('El sonido no está disponible en este navegador. Los avisos visuales siguen activos.');}}
 async function logout(){setBusy(true);try{await billingRequest('/api/cashier/auth/session',{token},'DELETE');onExit();}catch(cause){fail(cause);}finally{setBusy(false);}}
 const deliveryIntent=useRef(new Map<string,string>());
 async function deliver(id:string){if(busy||!live)return;setBusy(true);setError('');const key=deliveryIntent.current.get(id)??documentKey();deliveryIntent.current.set(id,key);try{await billingRequest(`/api/cashier/orders/${id}/deliver`,{token},'POST',{},key);setNotice('Entrega confirmada. El cliente recibirá el cambio de estado.');deliveryIntent.current.delete(id);await sync();}catch(cause){fail(cause);}finally{setBusy(false);}}
 return <div className="cash-app"><header className="cash-header"><a className="cash-brand" href="/" aria-label="Saborfusión Restaurant, carta"><RestaurantBrand/></a><span className={'cash-connection'+(live?' live':'')} role="status">{live?<Wifi size={16}/>:<WifiOff size={16}/>}<span>{live?'En tiempo real':'Reconectando'}</span></span><button className="cash-icon-button" onClick={()=>void toggleSound()} aria-pressed={sound} aria-label={sound?'Desactivar sonido':'Activar sonido'}>{sound?<Volume2 size={19}/>:<VolumeX size={19}/>}<span>Sonido {sound?'activo':'apagado'}</span></button><button className="cash-icon-button" aria-label="Salir" onClick={()=>void logout()} disabled={busy}><LogOut size={18}/><span>Salir</span></button></header>
 <main className="cash-main"><section className="cash-workspace-heading" aria-labelledby="cash-workspace-title"><span className="cash-eyebrow">SABORFUSIÓN PERSONAL</span><h1 id="cash-workspace-title">CAJA</h1></section> <nav className="cash-tabs" aria-label="Secciones de caja">{[{name:'Pago en proceso',Icon:Banknote,count:pending.length},{name:'Entregas',Icon:ShoppingBag,count:ready.length},{name:'Mesas',Icon:UtensilsCrossed,count:snapshot?.data.length??0},{name:'Boletas',Icon:ReceiptText}].map(({name,Icon,count})=><button key={name} aria-current={tab===name?'page':undefined} onClick={()=>{setTab(name);setError('');}}><Icon size={18} aria-hidden="true"/>{name}{count!==undefined&&<b>{count}</b>}</button>)}</nav><section className="cash-heading"><div><span className="cash-eyebrow">CADA CUENTA, CON CLARIDAD</span><h2>{tab==='Boletas'?'Boletas emitidas.':tab==='Mesas'?'Nuestras mesas.':tab==='Entregas'?'Listos para entregar.':'Pago en proceso.'}</h2><p>Cobros, entregas y mesas en un solo lugar.</p></div><div className="cash-due"><span>Por confirmar</span><strong>{billingMoney(pendingCents.toString())}</strong><small>{pending.length} {pending.length===1?'selección':'selecciones'} · demostración</small></div></section>

 <div className="cash-toolbar"><p>{tab==='Pago en proceso'?'Selecciones pendientes de pago. Cocina las recibirá únicamente después de confirmar el importe completo.':tab==='Entregas'?'Pedidos pagados y marcados como listos por cocina.':tab==='Mesas'?'Consulta el consumo y todos los métodos realmente registrados en cada visita.':'Comprobantes existentes de demostración, sin validez tributaria.'}</p><button className="cash-icon-button" aria-label="Actualizar caja" onClick={()=>void sync()}><RefreshCw size={17}/><span>Actualizar</span></button></div>
 {(error||syncError)&&<p className="cash-message" role="alert">{error||syncError}</p>}
 {!live&&snapshot&&<p className="cash-message">Las operaciones están pausadas hasta recuperar la conexión y sincronizar los datos.</p>}
 <div className={notice?'cash-message cash-notice':'sr-only'} role="status" aria-live="polite">{notice}</div>
 {!snapshot?<div className="cash-empty" role="status"><RefreshCw size={30}/><h2>Sincronizando caja…</h2><p>Recuperando las cuentas del restaurante.</p></div>:<>
 {tab==='Pago en proceso'&&(pending.length?<section className="cash-grid" aria-label="Selecciones por cobrar">{pending.map(payment=><button key={payment.id} className="cash-payment-card" disabled={!live} onClick={()=>{setSelected(payment);setError('');}}><header><div><span className="cash-eyebrow">{payment.kind==='PART'?'CUENTA DIVIDIDA':'SELECCIÓN PENDIENTE'}</span><h2>Mesa <b>{number(payment.tableNumber)}</b></h2></div><span className="cash-tag">Pago en proceso</span></header><Items items={payment.items}/>{payment.notes&&<p className="cash-notes">{payment.notes}</p>}<div className="cash-payment-meta"><Waiting since={payment.createdAt} now={now}/><span>{methodNames[payment.method]??'Sin seleccionar'}</span></div><footer><strong>{billingMoney(payment.totalCents)}</strong><span>Cobrar <ChevronRight size={17}/></span></footer></button>)}</section>:<Empty title="Todo al día." text="No hay selecciones pendientes de cobro." icon="cash"/>)}
 {tab==='Entregas'&&(ready.length?<section className="cash-grid" aria-label="Pedidos listos para entregar">{ready.map(order=><article className="cash-payment-card" key={order.id}><header><div><span className="cash-eyebrow">{order.fulfillment==='TAKEAWAY'?'PARA LLEVAR · ':''}PEDIDO #{order.id.slice(0,8).toUpperCase()}</span><h2>Mesa <b>{number(order.tableNumber)}</b></h2></div><span className="cash-tag">Pagado · Listo</span></header><Items items={order.items}/>{order.notes&&<p className="cash-notes">{order.notes}</p>}<Waiting since={order.createdAt} now={now}/><footer><strong>{billingMoney(order.totalCents)}</strong><button className="cash-primary" disabled={!live||busy} onClick={()=>void deliver(order.id)}><Check size={17}/>Confirmar entrega</button></footer></article>)}</section>:<Empty title="El próximo plato está en camino." text="Aquí aparecerán los pedidos pagados cuando cocina los marque como listos."/>)}
 {tab==='Mesas'&&<section className="cash-tables" aria-label="Estado de las mesas">{snapshot.data.map(row=>{const state=tableState(row),amount=tableAmounts(row);return <article key={row.table.id} className={'cash-table state-'+state.toLowerCase()}><header><span className="cash-eyebrow">MESA</span><span className="cash-tag">{tableLabels[state]}</span></header><strong className="cash-table-number">{number(row.table.number)}</strong><span className="cash-capacity">{row.table.capacity} personas</span><dl><div><dt>Total consumido</dt><dd>{billingMoney(amount.total.toString())}</dd></div><div><dt>Pagado</dt><dd>{billingMoney(amount.paid.toString())}</dd></div><div><dt>Saldo pendiente</dt><dd>{billingMoney(amount.balance.toString())}</dd></div></dl><p className="cash-methods"><CreditCard size={15}/>{paymentMethods(row.paidMethods)}</p>{state==='RELEASE'&&<small>El mozo puede cerrar la visita.</small>}{state==='REVIEW'&&<small>Requiere revisión administrativa; no se infieren pagos.</small>}</article>;})}</section>}
 {tab==='Boletas'&&<CashDocuments revision={snapshot.syncedAt} token={token} onUnauthorized={onExit}/>}
 </>}
 <footer className="cash-footer"><span>Saborfusión Restaurant · Caja</span><span>{snapshot?'Sincronizado '+new Date(snapshot.syncedAt).toLocaleTimeString('es-PE'):'Esperando conexión'} · Pagos de demostración</span></footer></main>
 <Dialog open={selected!==null} onOpenChange={open=>{if(!open)setSelected(null);}}><DialogContent className="cash-dialog cash-settlement-dialog">
  <header className="cash-settlement-header">
   <DialogTitle>Cobrar · Mesa {selected&&number(selected.tableNumber)}</DialogTitle>
   <DialogDescription>Revisa la selección y el importe antes de confirmar.</DialogDescription>
  </header>{selected&&<Settlement payment={selected} token={token} live={live} onUnauthorized={onExit} onDone={async replayed=>{setSelected(null);setNotice(replayed?'Este pago ya estaba confirmado. No se registró un segundo cobro.':'Pago de demostración confirmado. Cocina recibirá la selección cuando esté totalmente pagada.');await sync();}}/>}</DialogContent></Dialog>
 </div>;
}
function Empty({title,text,icon}:{title:string;text:string;icon?:string}){return <div className="cash-empty">{icon==='cash'?<Coins size={38} strokeWidth={1.3}/>:<UtensilsCrossed size={38} strokeWidth={1.3}/>}<h2>{title}</h2><p>{text}</p></div>;}
function Settlement({payment,token,live,onDone,onUnauthorized}:{payment:CashPayment;token:string;live:boolean;onDone:(replayed:boolean)=>Promise<void>;onUnauthorized:()=>void}){
 const [method,setMethod]=useState(cashierPaymentMethods.some(option=>option===payment.method)?payment.method:'CASH'),[received,setReceived]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const intent=useRef<{key:string;body:{method:string;receivedCents?:number}}|null>(null),running=useRef(false);
 const cents=cashReceived(received),total=BigInt(payment.totalCents),valid=Date.parse(payment.expiresAt)>Date.now()&&(method!=='CASH'||cents!==null&&cents>=total);
 async function submit(event:FormEvent){event.preventDefault();if(running.current||!live||!valid||!confirmed)return;running.current=true;setBusy(true);setError('');
  intent.current??={key:documentKey(),body:{method,...(method==='CASH'?{receivedCents:Number(cents)}:{})}};
  try{const result=await billingRequest<{replayed?:boolean}>(`/api/cashier/${payment.kind==='PART'?'parts':'checkouts'}/${payment.id}/settle`,{token},'POST',intent.current.body,intent.current.key);await onDone(result.replayed??false);}
  catch(cause){setError(cause instanceof Error?cause.message:'No se pudo confirmar.');if(cause instanceof BillingError&&cause.status===401)onUnauthorized();if(cause instanceof BillingError&&[400,409].includes(cause.status))intent.current=null;}
  finally{running.current=false;setBusy(false);}
 }
 return <form className="cash-settlement" onSubmit={event=>void submit(event)}>
  <p className="cash-settlement-total">
   <span>Importe por confirmar</span>
   <strong>{billingMoney(payment.totalCents)}</strong>
  </p>
  <Items items={payment.items}/>
  <fieldset disabled={busy||intent.current!==null}>
   <legend>Método de pago</legend>
   <div className="cash-payment-methods">
    {cashierPaymentMethods.map(value=><label key={value}>
     <input type="radio" name="settlement-method" checked={method===value} onChange={()=>{setMethod(value);setConfirmed(false);}}/>
     <span>{methodNames[value]}{value!=='CASH'&&<small>Simulado</small>}</span>
    </label>)}
   </div>
  </fieldset>
  {method==='CASH'&&<div className="cash-tender">
   <label>Dinero recibido (S/)<input inputMode="decimal" placeholder="0.00" value={received} onChange={event=>setReceived(event.target.value)} disabled={busy||intent.current!==null} required/></label>
   <output className="cash-change">
    <span>Vuelto</span>
    <strong>{cents!==null&&cents>=total?billingMoney((cents-total).toString()):'—'}</strong>
   </output>
  </div>}
  <label className="cash-check">
   <input type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)} disabled={busy}/>
   <span>{method==='CASH'?'Confirmo haber recibido el efectivo indicado.':'Confirmo registrar este pago digital de demostración.'}</span>
  </label>
  {error&&<p className="cash-message" role="alert">{error} Si la respuesta es incierta, actualiza la caja o reintenta aquí sin volver a recibir dinero.</p>}
  <footer className="cash-settlement-footer">
   <button className="cash-primary" disabled={busy||!live||!valid||!confirmed}>{busy?'Confirmando…':intent.current?'Reintentar confirmación':'Confirmar cobro'}</button>
   <p className="cash-demo">Demostración. No se realizan cargos bancarios ni operaciones con billeteras reales.</p>
  </footer>
 </form>;
}
function CashDocuments({token,onUnauthorized,revision}:{token:string;onUnauthorized:()=>void;revision:string}){
 const [rows,setRows]=useState<DocumentSummary[]>([]),[detail,setDetail]=useState<DocumentDetail|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[q,setQ]=useState(''),[kind,setKind]=useState('BOLETA'),[status,setStatus]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[page,setPage]=useState(1),[pages,setPages]=useState(0),[filters,setFilters]=useState('kind=BOLETA');
 function fail(cause:unknown){setError(cause instanceof Error?cause.message:'Documento no disponible.');if(cause instanceof BillingError&&cause.status===401)onUnauthorized();}
 useEffect(()=>{let stopped=false;setLoading(true);setError('');void billingRequest<{data:DocumentSummary[];meta:{totalPages:number}}>(`/api/cashier/documents?page=${page}&limit=20&${filters}`,{token}).then(result=>{if(!stopped){setRows(result.data);setPages(result.meta.totalPages);}}).catch(cause=>{if(!stopped)fail(cause);}).finally(()=>{if(!stopped)setLoading(false);});return()=>{stopped=true;};},[page,filters,token,revision]);
 function filter(event:FormEvent){event.preventDefault();setPage(1);setFilters(new URLSearchParams({...q?{q}:{},...kind?{kind}:{},...status?{status}:{},...from?{from}:{},...to?{to}:{}}).toString());}
 async function view(id:string){try{setDetail(await billingRequest<DocumentDetail>('/api/cashier/documents/'+id,{token}));}catch(cause){fail(cause);}}
 return <section className="cash-documents"><form className="cash-document-filters" onSubmit={filter}><label>Buscar serie o número<input type="search" value={q} onChange={e=>setQ(e.target.value)} maxLength={100} placeholder="Ej. B001 o 00000001"/></label><label>Tipo<select value={kind} onChange={e=>setKind(e.target.value)}><option value="">Todos</option><option value="BOLETA">Boletas</option><option value="FACTURA">Facturas</option><option value="PREBILL">Precuentas</option></select></label><label>Estado<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Todos</option><option value="ISSUED">Emitidos</option><option value="VOID">Anulados</option></select></label><label>Desde<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>Hasta<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label><button className="cash-primary"><Search size={17}/>Buscar</button></form>{error&&<p role="alert" className="cash-message">{error}</p>}{loading?<p role="status">Consultando comprobantes…</p>  :rows.length?<div className="cash-mini-documents" role="list" aria-label="Comprobantes emitidos">{rows.map(row=><article className="cash-mini-document" role="listitem" key={row.id}><header><span className="cash-document-icon"><ReceiptText size={22} strokeWidth={1.4} aria-hidden="true"/></span><span className="cash-tag">{row.status==='VOID'?'Anulado':row.kind==='FACTURA'?'Factura':row.kind==='PREBILL'?'Precuenta':'Boleta'}</span></header><h3><button className="cash-document-label" onClick={()=>void view(row.id)}>{row.label}</button></h3><time dateTime={row.issuedAt}>{documentDate(row.issuedAt)}</time><p className="cash-mini-table">Mesa {number(row.tableNumber)}<span>{row.orderIds?.map(id=>'#'+id.slice(0,8).toUpperCase()).join(', ')||'Visita de la mesa'}</span></p><div className="cash-mini-total"><span>Total</span><strong>{billingMoney(row.totalCents)}</strong></div><button className="cash-secondary cash-mini-print" onClick={()=>void view(row.id)}><Printer size={15} aria-hidden="true"/>Imprimir</button></article>)}</div>:<Empty title="Sin comprobantes en esta búsqueda." text="Prueba otros filtros. Los documentos emitidos se conservan en Order Service." icon="cash"/>}<div className="cash-document-pagination"><button className="cash-secondary" disabled={page<=1||loading} onClick={()=>setPage(p=>p-1)}>Anterior</button><span>Página {page} de {Math.max(1,pages)}</span><button className="cash-secondary" disabled={page>=pages||loading} onClick={()=>setPage(p=>p+1)}>Siguiente</button></div><Dialog open={detail!==null} onOpenChange={open=>{if(!open)setDetail(null);}}><DialogContent className="cash-dialog cash-ticket-dialog"><DialogTitle className="sr-only">{detail?.label??'Comprobante'}</DialogTitle><DialogDescription className="sr-only">Vista compacta del comprobante de demostración. Sin validez tributaria.</DialogDescription>{detail&&<><CashTicket document={detail}/><div className="cash-ticket-actions"><button className="cash-primary" onClick={()=>void openDocumentPdf('/api/cashier/documents/'+detail.id+'/pdf',{token},detail.label,'80MM',true).catch(fail)}><Printer size={16} aria-hidden="true"/>Imprimir</button><button className="cash-secondary" onClick={()=>void openDocumentPdf('/api/cashier/documents/'+detail.id+'/pdf',{token},detail.label,'80MM').catch(fail)}><Download size={16} aria-hidden="true"/>Descargar PDF</button></div><button className="cash-ticket-close cash-secondary" onClick={()=>setDetail(null)}>Cerrar</button></>}</DialogContent></Dialog></section>;
}
