import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCart } from '@/cart/cart-context';
import { useDining } from '@/dining/dining-context';
import { formatCents } from '@/lib/money';
import { clearPending, loadPending, orderRequest, OrderError, savePending, validReceipt, type Order, type PendingOrder, type Quote } from './api';

function createOrderKey() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // getRandomValues is also available over HTTP on the local network.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export function Checkout({onSuccess}:{onSuccess:(order:Order)=>void}){
  const cart=useCart();const {state:dining}=useDining();
  const [token,setToken]=useState('');const [quote,setQuote]=useState<Quote|null>(null);
  const [pending,setPending]=useState<PendingOrder|null>(loadPending);const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  const input={fulfillment:cart.state.fulfillment==='dine-in'?'DINE_IN' as const:'TAKEAWAY' as const,items:cart.state.items.map(item=>({productId:item.productId,quantity:item.quantity,notes:item.notes}))};
  const fingerprint=JSON.stringify(input);const [quotedInput,setQuotedInput]=useState('');
  const quoteValid=quote!==null&&fingerprint===quotedInput&&new Date(quote.expiresAt).getTime()>Date.now();
  const canReview=/^[0-9a-f]{64}$/.test(token)&&cart.state.items.length>0&&!cart.state.items.some(item=>!item.available||item.verification!=='checked')&&!cart.checking;
  async function review(){
    setBusy(true);setError('');setQuote(null);
    try{
      const result=await orderRequest<Quote>('/quote',token,input);
      if(dining.context&&(dining.context.table.number!==result.tableNumber||result.fulfillment!=='DINE_IN'))throw new Error('El código no corresponde a la mesa identificada por QR. Solicita el código correcto al personal.');
      setQuote(result);setQuotedInput(fingerprint);
    }catch(cause){setError(cause instanceof Error?cause.message:'No se pudo revisar el pedido');}finally{setBusy(false);}
  }
  async function confirm(){
    if(!pending&&!quoteValid)return;
    setBusy(true);setError('');
    let intent=pending;
    try{
      if(!intent){
        intent={key:createOrderKey(),grantId:quote!.grantId,body:{...input,quoteHash:quote!.quoteHash}};
        // Persistir antes de enviar. Si falla el almacenamiento, no se crea el pedido.
        savePending(intent);setPending(intent);cart.lock(intent.key);
      }
      const response=await orderRequest<{order:Order;replayed:boolean}>('',token,intent.body,intent.key);
      if(!validReceipt(response.order,intent))throw new OrderError('Respuesta incompleta. Reintenta para recuperar el pedido.',0);
      clearPending(intent.key);setPending(null);cart.completeOrder(intent.key);onSuccess(response.order);
    }catch(cause){
      // Los 5xx y errores de red son ambiguos: mantener exactamente el mismo intento.
      if(cause instanceof OrderError){
        const definitiveRejection=(!pending&&[400,401,403,409].includes(cause.status))||['PRICE_CHANGED','PRODUCT_UNAVAILABLE'].includes(cause.code??'');
        // Un 401 en recuperación no demuestra que el intento previo no se guardó.
        if(definitiveRejection&&intent){clearPending(intent.key);setPending(null);cart.unlock(intent.key);setQuote(null);}
      }
      setError(cause instanceof Error?cause.message:'No se pudo confirmar');
    }finally{setBusy(false);}
  }
  return <section className="checkout" aria-label="Confirmación del pedido"><label htmlFor="ordering-code">Código de cliente entregado por el personal</label><Input id="ordering-code" type="password" autoComplete="off" spellCheck={false} value={token} maxLength={64} onChange={event=>{setToken(event.target.value.trim());setQuote(null);}}/><p>El QR identifica la mesa. Este código autoriza tu selección durante la sesión y se conserva solo en memoria.</p>
    {pending?<p role="status">Hay una confirmación pendiente de respuesta. Introduce el mismo código y reintenta: se recuperará el pedido original. La selección está bloqueada para evitar duplicados. Si la sesión venció, solicita al personal verificar el pedido antes de crear otro.</p>:<Button variant="outline" disabled={!canReview||busy} onClick={()=>void review()}>{busy?'Validando…':'Revisar pedido con el servidor'}</Button>}
    {quoteValid&&<div className="cart-notice" role="status"><strong>Mesa {String(quote.tableNumber).padStart(2,'0')} · {quote.fulfillment==='DINE_IN'?'Para consumir en mesa':'Para llevar'}</strong><ul>{quote.items.map(item=><li key={item.productId}>{item.quantity} × {item.name}: {formatCents(item.subtotalCents)}</li>)}</ul><strong>Total confirmado: {formatCents(quote.totalCents)}</strong><p>Revisa los precios antes de confirmar. El pedido se guardará en estado pendiente. Cocina recibirá el pedido para prepararlo.</p></div>}
    {error&&<p role="alert" className="cart-notice">{error}</p>}
    <Button className="confirm-cart" disabled={busy||!/^[0-9a-f]{64}$/.test(token)||(!pending&&!quoteValid)} onClick={()=>void confirm()}>{busy?'Procesando…':pending?'Reintentar mismo pedido':'Confirmar pedido'}</Button>
  </section>;
}
export function OrderConfirmation({order}:{order:Order}){return <section className="cart-notice" role="status" aria-label="Pedido confirmado"><span className="eyebrow">Selección registrada</span><h3>Pedido guardado</h3><p>Identificador: <strong className="order-id">{order.id}</strong></p><p>Mesa {String(order.tableNumber).padStart(2,'0')} · {order.fulfillment==='DINE_IN'?'Para consumir en mesa':'Para llevar'}</p><p>Estado: <strong>{order.status==='PENDING'?'Pendiente (PENDING)':order.status}</strong></p><ul>{order.items.map(item=><li key={item.productId}>{item.quantity} × {item.name} · {formatCents(item.subtotalCents)}{item.notes&&<p>Observaciones: {item.notes}</p>}</li>)}</ul><p>Total: <strong>{formatCents(order.totalCents)}</strong></p><p>Tu pedido se guardó correctamente. No se ha realizado ningún cobro. Puedes consultar su estado con el personal.</p></section>;}
