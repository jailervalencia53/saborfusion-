import { isPaymentMethod, type PaymentMethod } from '@/billing/payment-methods';
export const statuses=['PENDING','ACCEPTED','PREPARING','READY','DELIVERED','CANCELLED'] as const;
export type Status=typeof statuses[number];
export const statusLabels:Record<Status,string>={PENDING:'Confirmado',ACCEPTED:'Aceptado por el restaurante',PREPARING:'En preparación',READY:'Listo',DELIVERED:'Entregado',CANCELLED:'Cancelado'};
export interface TrackedOrder {
  id:string;version:number;status:Status;tableNumber:number;fulfillment:'DINE_IN'|'TAKEAWAY';notes:string;createdAt:string;updatedAt:string;totalCents:number;
  items:{productId:string;name:string;quantity:number;notes:string;unitPriceCents:number;subtotalCents:number}[];
  history:{id:string;status:Status;version:number;occurredAt:string}[];
  kitchen:{available:boolean;received:boolean;receivedAt:string|null};
  payment:{method:PaymentMethod|'SHARED';isDemo:true;paidAt:string;totalCents:number}|null;
}
export function presentationStatus(order:TrackedOrder){return ['PENDING','ACCEPTED'].includes(order.status)&&order.kitchen.received?'Recibido en cocina':statusLabels[order.status];}
const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const date=(value:unknown):value is string=>typeof value==='string'&&Number.isFinite(Date.parse(value));
export function validTrackedOrder(value:unknown):value is TrackedOrder{
  if(!value||typeof value!=='object')return false;const row=value as TrackedOrder;
  if(!uuid(row.id)||!Number.isInteger(row.version)||row.version<0||!statuses.includes(row.status)||!Number.isInteger(row.tableNumber)||row.tableNumber<1||row.tableNumber>999||!['DINE_IN','TAKEAWAY'].includes(row.fulfillment)||typeof row.notes!=='string'||!date(row.createdAt)||!date(row.updatedAt)||!Number.isSafeInteger(row.totalCents)||row.totalCents<=0||!Array.isArray(row.items)||!row.items.length||row.items.length>50||!Array.isArray(row.history))return false;
  if(!row.items.every(item=>uuid(item.productId)&&typeof item.name==='string'&&typeof item.notes==='string'&&Number.isInteger(item.quantity)&&item.quantity>0&&item.quantity<=99&&Number.isSafeInteger(item.unitPriceCents)&&item.unitPriceCents>0&&Number.isSafeInteger(item.subtotalCents)&&item.subtotalCents===item.quantity*item.unitPriceCents)||row.items.reduce((sum,item)=>sum+item.subtotalCents,0)!==row.totalCents)return false;
  if(!row.history.every(event=>uuid(event.id)&&statuses.includes(event.status)&&Number.isInteger(event.version)&&event.version>=0&&event.version<=row.version&&date(event.occurredAt))||new Set(row.history.map(event=>event.version)).size!==row.history.length)return false;
  if(!row.kitchen||typeof row.kitchen.available!=='boolean'||typeof row.kitchen.received!=='boolean'||row.kitchen.receivedAt!==null&&!date(row.kitchen.receivedAt)||row.kitchen.receivedAt!==null&&!row.kitchen.received)return false;
  return row.payment===null||!!row.payment&&(row.payment.method==='SHARED'||isPaymentMethod(row.payment.method))&&row.payment.isDemo===true&&date(row.payment.paidAt)&&row.payment.totalCents===row.totalCents;
}
export function mergeSnapshot(previous:TrackedOrder|undefined,incoming:TrackedOrder):TrackedOrder{
  if(!previous)return incoming;
  const latest=incoming.version<previous.version?previous:incoming;
  const receipt=previous.kitchen.received?previous.kitchen:incoming.kitchen;
  return {...latest,kitchen:{...latest.kitchen,received:receipt.received,receivedAt:receipt.receivedAt}};
}
export function acceptNotice(value:unknown,seen:Set<string>,orders:TrackedOrder[]):boolean{
  if(!value||typeof value!=='object')return false;const event=value as {eventId:string;orderId:string;version:number};
  if(!uuid(event.eventId)||!uuid(event.orderId)||!Number.isInteger(event.version)||event.version<0||seen.has(event.eventId))return false;
  seen.add(event.eventId);if(seen.size>1000)seen.delete(seen.values().next().value!);
  return event.version>=(orders.find(order=>order.id===event.orderId)?.version??-1);
}
export function timeline(order:TrackedOrder){
  const reached=new Set([...order.history.map(event=>event.status),order.status]);
  const progress=reached.has('DELIVERED')?4:reached.has('READY')?3:reached.has('PREPARING')?2:order.kitchen.received?1:0;
  const stamp=(status:Status)=>order.history.find(event=>event.status===status)?.occurredAt??null;
  return [
    {label:'Confirmado',at:order.createdAt},
    {label:'Recibido en cocina',at:order.kitchen.receivedAt},
    {label:'En preparación',at:stamp('PREPARING')},
    {label:'Listo',at:stamp('READY')},
    {label:'Entregado',at:stamp('DELIVERED')},
  ].map((step,index)=>({...step,done:index<=progress,current:index===progress&&order.status!=='CANCELLED'}));
}
