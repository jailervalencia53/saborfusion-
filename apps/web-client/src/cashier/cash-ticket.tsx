import {billingMoney,type DocumentDetail} from '@/billing/api';
import {documentDate} from '@/billing/date';
import '@/billing/receipt-paper.css';
import {paymentMethods} from './model';

export function CashTicket({document}:{document:DocumentDetail}){
 const snapshot=document.snapshot,receiver=snapshot.receiver;
 return <article className="cash-ticket" aria-label="Vista del ticket">
  <header><img src="/images/logo-sabor.jpg" alt="Saborfusión Restaurant"/><strong>SABORFUSIÓN RESTAURANT</strong>
   <div className="cash-ticket-number"><span>{document.kind==='FACTURA'?'FACTURA':document.kind==='PREBILL'?'PRECUENTA':'BOLETA DE VENTA'}</span><b>{document.label}</b></div>
  </header>
  {document.status==='VOID'&&<p className="cash-ticket-void">ANULADO</p>}
  <dl className="cash-ticket-info"><div><dt>Fecha</dt><dd>{documentDate(document.issuedAt)}</dd></div><div><dt>Mesa</dt><dd>{String(document.tableNumber).padStart(2,'0')}</dd></div>
   {snapshot.orders.length>0&&<div><dt>{snapshot.orders.length===1?'Pedido':'Pedidos'}</dt><dd>{snapshot.orders.map(o=>'#'+o.id.slice(0,8).toUpperCase()).join(', ')}</dd></div>}
   <div><dt>Cliente</dt><dd>{receiver?.businessName||receiver?.name||'Público general'}</dd></div>
   {receiver?.dni&&<div><dt>DNI</dt><dd>{receiver.dni}</dd></div>}{receiver?.ruc&&<div><dt>RUC</dt><dd>{receiver.ruc}</dd></div>}{receiver?.address&&<div><dt>Dirección</dt><dd>{receiver.address}</dd></div>}
  </dl>
  <ul className="cash-ticket-lines">{snapshot.lines.map((line,i)=><li key={i}><span>{line.quantity}</span><span>{line.name}{line.source==='PENDING_SELECTION'&&<small>Pendiente de pago</small>}</span><b>{billingMoney(line.subtotalCents)}</b></li>)}</ul>
  <div className="cash-ticket-total"><span>TOTAL</span><strong>{billingMoney(document.totalCents)}</strong></div>
  {document.kind==='PREBILL'&&<dl className="cash-ticket-info"><div><dt>Pagado</dt><dd>{billingMoney(document.paidCents)}</dd></div><div><dt>Saldo</dt><dd>{billingMoney(document.balanceCents)}</dd></div></dl>}
  {snapshot.payments.length>0&&<p className="cash-ticket-payment"><span>Pago</span><span>{paymentMethods(snapshot.payments.map(p=>p.method))}</span></p>}
  <footer><strong>¡Gracias por tu preferencia!</strong><p>Documento de demostración<br/>SIN VALIDEZ TRIBUTARIA</p></footer>
 </article>;
}
