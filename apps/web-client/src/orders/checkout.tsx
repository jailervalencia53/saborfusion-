import { paymentMethodLabel, simulatedPaymentMethods } from '@/billing/payment-methods';
import {ReceiptFields,receiptInput,type ReceiptInput} from '@/billing/receipt-fields';
import { billingRequest } from '@/billing/api';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCart } from '@/cart/cart-context';
import { useDining } from '@/dining/dining-context';
import { CustomerDocuments } from '@/billing/documents';
import { formatCents } from '@/lib/money';
import { clearPending, loadPending, orderRequest, OrderError, savePending, validPayment, validReceipt, type Order, type PaymentMethod, type PaymentRequest, type PendingOrder, type Quote } from './api';

function createOrderKey(){
  if(typeof crypto.randomUUID==='function')return crypto.randomUUID();
  const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]!&15)|64;bytes[8]=(bytes[8]!&63)|128;
  const hex=Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
export function Checkout({onSuccess}:{onSuccess:(order:Order)=>void}){
  const cart=useCart();const {state:dining,customer,retry}=useDining();
  const [receipt,setReceipt]=useState<ReceiptInput>({kind:'BOLETA'});
  const [manualToken,setManualToken]=useState('');const token=dining.status==='none'?manualToken:customer.token;
  const [quote,setQuote]=useState<Quote|null>(null);const [quotedInput,setQuotedInput]=useState('');
  const [method,setMethod]=useState<PaymentMethod>('YAPE');
  const [pending,setPending]=useState<PendingOrder|null>(loadPending);
  const [payment,setPayment]=useState<PaymentRequest|null>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  const input={fulfillment:cart.state.fulfillment==='dine-in'?'DINE_IN' as const:'TAKEAWAY' as const,items:cart.state.items.map(item=>({productId:item.productId,quantity:item.quantity,notes:item.notes}))};
  const fingerprint=JSON.stringify(input);
  const quoteValid=quote!==null&&fingerprint===quotedInput&&Date.parse(quote.expiresAt)>Date.now();
  const tokenValid=/^[0-9a-f]{64}$/.test(token);
  const canReview=tokenValid&&(dining.status==='none'||customer.ready)&&cart.state.items.length>0&&!cart.state.items.some(item=>!item.available||item.verification!=='checked')&&!cart.checking;

  async function review(){
    setBusy(true);setError('');setQuote(null);
    try{
      const result=await orderRequest<Quote>('/quote',token,input);
      if(dining.context&&(result.tableNumber!==dining.context.table.number||result.fulfillment!=='DINE_IN'))throw new Error('La autorización no corresponde a esta mesa. Vuelve a abrir su QR.');
      setQuote(result);setQuotedInput(fingerprint);
    }catch(cause){setError(cause instanceof Error?cause.message:'No se pudo revisar la selección');}finally{setBusy(false);}
  }
  function applyResult(result:unknown,intent:PendingOrder){
    if(!validPayment(result,intent))throw new OrderError('Respuesta de pago incompleta. Recupera el mismo intento.',0);
    if(result.shared?.id===result.checkout.id){
      clearPending(intent.key);setPending(null);setPayment(null);cart.completeOrder(intent.key);
      window.dispatchEvent(new Event('saborfusion:account'));return;
    }
    if(result.checkout.status==='PAID'){
      clearPending(intent.key);setPending(null);setPayment(null);cart.completeOrder(intent.key);onSuccess(result.order!);return;
    }
    if(['CANCELLED','EXPIRED'].includes(result.checkout.status)){
      clearPending(intent.key);setPending(null);setPayment(null);cart.unlock(intent.key);setQuote(null);
      setError(result.checkout.status==='EXPIRED'?'La solicitud de pago venció. Tu carrito se conserva; revisa otra vez los platos.':'Solicitud cancelada. Tu carrito se conserva.');return;
    }
    const saved={...intent,checkoutId:result.checkout.id};savePending(saved);setPending(saved);setPayment(result.checkout);
  }
  async function recover(){
    if(busy||!pending||!tokenValid)return;setBusy(true);setError('');
    try{
      if(!pending.method){
        // Recover only orders started before the payment rollout; the server rejects new unpaid orders.
        const response=await orderRequest<{order:Order}>('',token,pending.body,pending.key);
        if(!validReceipt(response.order,pending))throw new OrderError('No se pudo recuperar el pedido anterior.',0);
        clearPending(pending.key);setPending(null);cart.completeOrder(pending.key);onSuccess(response.order);return;
      }
      const result=await orderRequest<unknown>(pending.checkoutId?`/checkouts/${pending.checkoutId}`:'/checkouts',token,pending.checkoutId?undefined:{...pending.body,method:pending.method},pending.checkoutId?undefined:pending.key);
      applyResult(result,pending);
    }catch(cause){setError(cause instanceof Error?cause.message:'No se pudo recuperar el pago. Tu selección se conserva.');}finally{setBusy(false);}
  }
  async function begin(){
    if(busy||!quoteValid||!canReview)return;setBusy(true);setError('');
    let document:ReceiptInput|undefined;try{document=receiptInput(receipt);}catch(cause){setError((cause as Error).message);setBusy(false);return;}
    const intent:PendingOrder={key:createOrderKey(),grantId:quote!.grantId,body:{...input,quoteHash:quote!.quoteHash,...(document?{receipt:document}:{})},method};
    let stored=false;
    try{
      savePending(intent);stored=true;setPending(intent);cart.lock(intent.key);
      applyResult(await orderRequest<unknown>('/checkouts',token,{...intent.body,method},intent.key),intent);
    }catch(cause){
      if(stored&&cause instanceof OrderError&&[400,401,403,409].includes(cause.status)){
        clearPending(intent.key);setPending(null);cart.unlock(intent.key);setQuote(null);
      }
      setError(cause instanceof Error?cause.message:'No se pudo iniciar el pago.');
    }finally{setBusy(false);}
  }
  async function action(kind:'demo-pay'|'cancel'){
    if(busy||!pending?.checkoutId||!tokenValid)return;setBusy(true);setError('');
    try{applyResult(await orderRequest<unknown>(`/checkouts/${pending.checkoutId}/${kind}`,token,{}),pending);}
    catch(cause){setError(cause instanceof Error?cause.message:'No se pudo confirmar la respuesta. Recupera el mismo pago antes de intentar otro.');}
    finally{setBusy(false);}
  }
  async function share(){
    if(busy||!pending?.checkoutId||!tokenValid)return;
    if(!window.confirm('¿Compartir esta selección con la mesa? Se trasladará a Mi cuenta. Cocina la recibirá cuando se pague totalmente. Los nombres de los platos e importes serán visibles en la visita; las observaciones y credenciales siguen privadas.'))return;
    setBusy(true);setError('');
    try{
      await billingRequest('/api/account/selections/'+pending.checkoutId+'/share',{token},'POST',{},pending.key);
      clearPending(pending.key);cart.completeOrder(pending.key);setPending(null);setPayment(null);
      window.dispatchEvent(new Event('saborfusion:account'));
    }catch(cause){setError(cause instanceof Error?cause.message:'No se pudo compartir. Reintenta el mismo intento.');}finally{setBusy(false);}
  }
  useEffect(()=>{
    if(!pending?.checkoutId||!tokenValid||busy)return;
    const interval=window.setInterval(()=>void recover(),4000);
    return()=>window.clearInterval(interval);
    // A new interval uses the current payment and credential after each completed request.
  },[pending,token,busy]);

  return <section className="checkout" aria-label="Confirmación del pedido">
    {dining.status==='none'&&pending&&!pending.method?<details open><summary>Recuperar una confirmación anterior</summary><p>Este intento se inició con el acceso anterior. Solicita ayuda al personal para recuperarlo antes de crear otro.</p><label htmlFor="ordering-code">Clave de recuperación del intento anterior</label><Input id="ordering-code" type="password" autoComplete="off" spellCheck={false} value={manualToken} maxLength={64} onChange={event=>{setManualToken(event.target.value.trim());setQuote(null);}}/></details>:dining.status==='none'?<div className="cart-notice" role="status"><h3>Escanea el QR de tu mesa</h3><p>Abre el QR de tu mesa para pedir sin códigos. El enlace general permite explorar la carta y conservar tu selección.</p><p>{pending?'Vuelve al QR de esta visita en la misma pestaña para recuperar el pago pendiente. No inicies otro pago hasta verificar el resultado.':'Con el QR encendido, tu acceso se prepara al entrar. Para llevar, consulta al personal.'}</p></div>:<div className="cart-notice" role="status">
      {customer.ready?null:dining.status==='error'?<p>{dining.error} Escanea nuevamente un QR vigente.</p>:dining.status==='loading'?<p>Comprobando tu mesa con el restaurante…</p>:dining.context?.session.status!=='OPEN'?<p>Esta visita no está activa. Comprueba tu mesa o vuelve a vincular el acceso.</p>:<p>Activando el acceso de tu mesa…</p>}
      {!customer.ready&&<Button variant="outline" disabled={busy||dining.status==='loading'} onClick={retry}>Comprobar mesa</Button>}
      {customer.error&&<><p role="alert">{customer.error}</p><Button variant="outline" disabled={busy||!!pending} onClick={customer.renew}>Actualizar acceso de esta visita</Button></>}
    </div>}
    <small className="checkout-demo-note">Pago de demostración. No se realizan cobros bancarios.</small>
    {pending?<>
      <p role="status">{payment?payment.method==='CASH'?'Esperando la confirmación del efectivo por el personal. Tu selección todavía no se ha enviado a cocina.':'La selección está lista para un pago digital simulado. Todavía no se ha enviado a cocina.':'Hay un intento pendiente. Recupera el mismo pago antes de modificar tu carrito.'}</p>
      {payment&&<div className="cart-notice"><strong>Solicitud {payment.id.slice(0,8)} · Mesa {String(payment.tableNumber).padStart(2,'0')}</strong><p>Método: {paymentMethodLabel(payment.method)}</p><p>Total: {formatCents(payment.totalCents)}</p><p>Vence: {new Date(payment.expiresAt).toLocaleTimeString('es-PE',{hour:'2-digit',minute:'2-digit'})}</p></div>}
      {payment&&payment.method!=='CASH'&&<Button disabled={busy||!tokenValid} onClick={()=>void action('demo-pay')}>Simular pago digital</Button>}
      {payment?.status==='PENDING'&&<Button variant="outline" disabled={busy||!tokenValid} onClick={()=>void share()}>Compartir selección y dividir el pago</Button>}
      <Button variant="outline" disabled={busy||!tokenValid} onClick={()=>void recover()}>{busy?'Consultando…':'Recuperar estado del pago'}</Button>
      {pending.checkoutId&&<Button variant="ghost" disabled={busy||!tokenValid} onClick={()=>void action('cancel')}>Cancelar solicitud de pago</Button>}
    </>:<>
      <fieldset className="fulfillment payment-options" disabled={busy}><legend>¿Cómo deseas pagar?</legend>{simulatedPaymentMethods.map(option=><label key={option}>
        <input type="radio" name="payment-method" checked={method===option} onChange={()=>setMethod(option)}/>
        {paymentMethodLabel(option)}
      </label>)}<label><input type="radio" name="payment-method" checked={method==='CASH'} onChange={()=>setMethod('CASH')}/>Efectivo con el personal</label></fieldset>
      {quoteValid&&<ReceiptFields value={receipt} onChange={setReceipt} disabled={busy}/>}
      {quoteValid&&<p className="checkout-confirmed" role="status">Total confirmado <strong>{formatCents(quote.totalCents)}</strong>{quote.totalCents!==cart.total&&<span>El importe actualizado difiere del carrito. Revisa los precios antes de continuar.</span>}</p>}
      {!quoteValid?<Button className="confirm-cart" disabled={!canReview||busy} onClick={()=>void review()}>{busy?'Validando...':'Revisar pedido'}</Button>:<Button className="confirm-cart" disabled={busy||!canReview} onClick={()=>void begin()}>{busy?'Preparando...':method==='CASH'?'Solicitar pago en efectivo':'Continuar al pago simulado'}</Button>}
    </>}
    {error&&<p role="alert" className="cart-notice">{error}</p>}
  </section>;
}
export function OrderConfirmation({order}:{order:Order}){return <section className="cart-notice" role="status" aria-label="Pedido confirmado"><span className="eyebrow">Selección registrada</span><h3>Pedido guardado</h3><p>Identificador: <strong className="order-id">{order.id}</strong></p><p>Mesa {String(order.tableNumber).padStart(2,'0')} · {order.fulfillment==='DINE_IN'?'Para consumir en mesa':'Para llevar'}</p><p>Estado: <strong>{order.status==='PENDING'?'Pendiente (PENDING)':order.status}</strong></p><ul>{order.items.map(item=><li key={item.productId}>{item.quantity} × {item.name} · {formatCents(item.subtotalCents)}{item.notes&&<p>Observaciones: {item.notes}</p>}</li>)}</ul><p>Total: <strong>{formatCents(order.totalCents)}</strong></p><p>Tu pedido está guardado y disponible para cocina. Esta aplicación usa pagos de demostración; no realiza cobros bancarios.</p><Button variant="outline" onClick={()=>window.dispatchEvent(new Event('saborfusion:my-orders'))}>Ver seguimiento de mi pedido</Button><CustomerDocuments key={order.id} orderId={order.id} initialOpen/></section>;}
