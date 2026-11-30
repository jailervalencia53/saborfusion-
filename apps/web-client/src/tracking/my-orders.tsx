import { paymentMethodLabel } from '@/billing/payment-methods';
import { ReviewInvitation } from '@/feedback/reviews';
import type { RefObject } from 'react';
import { Check,RefreshCw,ShoppingBag,Volume2 } from 'lucide-react';
import { Dialog,DialogContent,DialogTitle,DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useDining } from '@/dining/dining-context';
import { CustomerDocuments } from '@/billing/documents';
import { formatCents } from '@/lib/money';
import { presentationStatus,statusLabels,timeline,type TrackedOrder } from './model';
import { useMyOrders } from './use-my-orders';
const timestamp=(value:string)=>new Intl.DateTimeFormat('es-PE',{dateStyle:'short',timeStyle:'short',timeZone:'America/Lima'}).format(new Date(value));
const connections={connecting:'Conectando…',live:'En vivo',offline:'Sin conexión en vivo',fallback:'Sincronizando por consulta',expired:'Acceso vencido'};
export function MyOrders({open,onOpenChange,trigger}:{open:boolean;onOpenChange:(open:boolean)=>void;trigger:RefObject<HTMLButtonElement|null>}){
  const {customer}=useDining();const state=useMyOrders(customer.token,open);
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="my-orders-dialog" onCloseAutoFocus={event=>{event.preventDefault();trigger.current?.focus();}}>
    <header className="my-orders-heading"><span className="eyebrow">De nuestra cocina a tu mesa</span><DialogTitle>Mis pedidos</DialogTitle><DialogDescription>Tu pedido, de nuestra cocina a tu mesa.</DialogDescription></header>
    {!customer.token?<div className="my-orders-empty"><ShoppingBag aria-hidden="true"/><h3>Abre el QR de tu mesa</h3><p>Para consultar pedidos necesitas conservar el acceso de esta visita en la misma pestaña. Si lo perdiste, solicita ayuda al personal.</p></div>:<>
      <div className="tracking-tools"><span role="status" className={'tracking-connection '+state.connection}><i/>{connections[state.connection]}</span><Button variant="outline" size="small" disabled={state.loading||state.connection==='expired'} onClick={state.refresh}><RefreshCw size={15} aria-hidden="true"/>{state.loading?'Actualizando…':'Actualizar pedidos'}</Button><Button variant="ghost" size="small" aria-pressed={state.soundEnabled} onClick={()=>void state.toggleSound()}><Volume2 size={16} aria-hidden="true"/>{state.soundEnabled?'Silenciar avisos':'Activar sonido'}</Button></div>
      {state.announcement&&<p role="status" className="tracking-notice">{state.announcement}</p>}
      {state.error&&<p role="alert" className="cart-notice">{state.error}</p>}{state.soundError&&<p role="alert">{state.soundError}</p>}
      {state.loading&&!state.orders.length&&!state.error&&<p role="status">Consultando tus pedidos…</p>}
      {!state.loading&&!state.orders.length&&!state.error&&<div className="my-orders-empty"><ShoppingBag aria-hidden="true"/><h3>Aún no tienes pedidos</h3><p>Cuando confirmes el pago, podrás seguir tu pedido aquí.</p></div>}
      <div className="tracking-orders">{state.orders.map(order=><OrderCard key={order.id} order={order}/>)}</div>
      <p className="tracking-privacy">El historial está disponible mientras tu credencial sea válida. Cerrar la pestaña o perder su almacenamiento puede impedir recuperarlo. No compartas tu acceso.</p>
    </>}
  </DialogContent></Dialog>;
}
function OrderCard({order}:{order:TrackedOrder}){
  const steps=timeline(order);
  return <article className="tracked-order" data-testid={'customer-order-'+order.id}>
    <header><div><span className="eyebrow">Mesa {String(order.tableNumber).padStart(2,'0')}</span><h3>Pedido {order.id.slice(0,8)}</h3><time dateTime={order.createdAt}>{timestamp(order.createdAt)}</time></div><span className={'tracking-state '+order.status.toLowerCase()}>{presentationStatus(order)}</span></header>
    {order.status==='CANCELLED'&&<p className="tracking-notice">Este pedido fue cancelado y no seguirá avanzando. Consulta al personal si necesitas revisar el registro del pago.</p>}
    {order.status==='ACCEPTED'&&!order.kitchen.received&&<p>El restaurante aceptó tu pedido. Esperamos la confirmación de recepción de cocina.</p>}
    {!order.kitchen.available&&<p className="tracking-help">La confirmación de recepción de cocina no se pudo actualizar. Se muestra el último estado confirmado del pedido.</p>}
    <ol className="order-timeline" aria-label="Seguimiento del pedido">{steps.map(step=><li key={step.label} className={step.done?'complete':''} aria-current={step.current?'step':undefined}><span className="timeline-point" aria-hidden="true">{step.done?<Check size={13}/>:null}</span><div><strong>{step.label}</strong>{step.at&&step.done&&<time dateTime={step.at}>{timestamp(step.at)}</time>}</div></li>)}</ol>
    <ul className="tracked-items">{order.items.map(item=><li key={item.productId}><div><strong>{item.quantity} × {item.name}</strong>{item.notes&&<p>Observaciones: {item.notes}</p>}</div><span>{formatCents(item.subtotalCents)}</span></li>)}</ul>
    {order.notes&&<p className="tracking-notice"><strong>Observaciones del pedido:</strong> {order.notes}</p>}
    <div className="tracked-total"><span>{order.payment?'Total pagado · demostración':'Total registrado'}</span><strong>{formatCents(order.totalCents)}</strong></div>
    {order.payment?<p className="tracking-help">{order.payment.method==='SHARED'?'Pago compartido':paymentMethodLabel(order.payment.method)} · {timestamp(order.payment.paidAt)}</p>:<p className="tracking-help">Pedido anterior: información de pago no disponible.</p>}
    <details className="tracking-history"><summary>Historial registrado</summary>{order.history.length?<ul>{order.history.map(event=><li key={event.id}>{statusLabels[event.status]} · <time dateTime={event.occurredAt}>{timestamp(event.occurredAt)}</time></li>)}</ul>:<p>No hay fechas de transición registradas para este pedido anterior.</p>}{order.kitchen.receivedAt&&<p>Recepción en cocina: <time dateTime={order.kitchen.receivedAt}>{timestamp(order.kitchen.receivedAt)}</time>.</p>}</details>
    {order.status==='DELIVERED'&&<ReviewInvitation orderId={order.id}/>}
    <CustomerDocuments orderId={order.id} paid={!!order.payment} shared={order.payment?.method==='SHARED'}/>
  </article>;
}
