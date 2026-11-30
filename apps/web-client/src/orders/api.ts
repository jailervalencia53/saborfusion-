import { isPaymentMethod, type PaymentMethod } from '@/billing/payment-methods';
import type {ReceiptInput} from '@/billing/receipt-fields';
import { baseUrl } from '@/lib/api';
export interface OrderLine {productId:string;name:string;quantity:number;notes:string;unitPriceCents:number;subtotalCents:number}
export interface Quote {quoteHash:string;grantId:string;tableNumber:number;fulfillment:'DINE_IN'|'TAKEAWAY';expiresAt:string;items:OrderLine[];totalCents:number}
export interface Order extends Omit<Quote,'quoteHash'|'grantId'|'expiresAt'> {id:string;status:string;createdAt:string}
export interface OrderInput {receipt?:ReceiptInput;fulfillment:'DINE_IN'|'TAKEAWAY';items:{productId:string;quantity:number;notes:string}[];quoteHash:string}
export type { PaymentMethod } from '@/billing/payment-methods';
export interface PendingOrder {key:string;grantId:string;body:OrderInput;method?:PaymentMethod;checkoutId?:string}
export interface PaymentRequest {id:string;clientGrantId:string;idempotencyKey:string;diningSessionId:string;method:PaymentMethod;status:'PENDING'|'PAID'|'CANCELLED'|'EXPIRED';isDemo:true;totalCents:number;expiresAt:string;tableNumber:number;snapshot:Quote;receivedCents:number|null;changeCents:number|null}
export interface PaymentResult {checkout:PaymentRequest;order:Order|null;replayed:boolean;shared?:{id:string;status:string}}
export function validPayment(value:unknown,intent:PendingOrder):value is PaymentResult{
  if(!value||typeof value!=='object')return false;
  const result=value as PaymentResult;const payment=result.checkout;
  return Boolean(payment&&uuid.test(payment.id)&&payment.clientGrantId===intent.grantId&&payment.idempotencyKey===intent.key&&payment.method===intent.method&&payment.isDemo===true&&['PENDING','PAID','CANCELLED','EXPIRED'].includes(payment.status)&&Number.isSafeInteger(payment.totalCents)&&payment.totalCents>0&&payment.snapshot?.totalCents===payment.totalCents&&(payment.status==='PAID'?validReceipt(result.order,intent):result.order===null));
}
export class OrderError extends Error {constructor(message:string,readonly status:number,readonly code?:string){super(message);}}
export async function orderRequest<T>(path:string,token:string,body?:unknown,key?:string):Promise<T>{
  let response:Response;
  try{response=await fetch(`${baseUrl}/orders${path}`,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`,...(key?{'Idempotency-Key':key}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(25000)});}catch{throw new OrderError('Sin respuesta del servidor. Tu selección se conserva; reintenta el mismo pedido.',0);}
  let payload:unknown;try{payload=await response.json();}catch{throw new OrderError('Respuesta incompleta. Reintenta el mismo pedido.',0);}
  if(!response.ok){const {message,code}=(payload??{}) as {message?:unknown;code?:unknown};throw new OrderError(typeof message==='string'?message:'No se pudo validar el pedido. Actualiza la carta y revisa la autorización.',response.status,typeof code==='string'?code:undefined);}
  return payload as T;
}
const STORAGE='saborfusion.order.pending.v1';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validReceipt(value:unknown,intent:PendingOrder):value is Order{
  if(!value||typeof value!=='object')return false;
  const order=value as Order&{idempotencyKey:string;clientGrantId:string};
  if(!uuid.test(order.id)||order.idempotencyKey!==intent.key||order.clientGrantId!==intent.grantId||order.fulfillment!==intent.body.fulfillment||!Number.isInteger(order.tableNumber)||order.tableNumber<1||order.tableNumber>999||!['PENDING','ACCEPTED','PREPARING','READY','DELIVERED','CANCELLED'].includes(order.status)||!Number.isSafeInteger(order.totalCents)||order.totalCents<=0||!Array.isArray(order.items)||order.items.length!==intent.body.items.length)return false;
  let total=0;const ids=new Set<string>();
  for(const item of order.items){
    const requested=intent.body.items.find(line=>line.productId===item.productId);
    if(!requested||ids.has(item.productId)||item.quantity!==requested.quantity||item.notes!==requested.notes.trim()||typeof item.name!=='string'||!Number.isSafeInteger(item.unitPriceCents)||item.unitPriceCents<=0||!Number.isSafeInteger(item.subtotalCents)||item.subtotalCents!==item.quantity*item.unitPriceCents)return false;
    ids.add(item.productId);total+=item.subtotalCents;
  }
  return Number.isSafeInteger(total)&&total===order.totalCents;
}
export function loadPending():PendingOrder|null{
  try{
    const raw=sessionStorage.getItem(STORAGE);if(!raw)return null;const value=JSON.parse(raw) as PendingOrder;
    if(!value||!uuid.test(value.key)||!uuid.test(value.grantId)||!value.body||!['DINE_IN','TAKEAWAY'].includes(value.body.fulfillment)||!/^[0-9a-f]{64}$/.test(value.body.quoteHash)||!Array.isArray(value.body.items)||!value.body.items.length||value.body.items.length>50||new Set(value.body.items.map(item=>item.productId)).size!==value.body.items.length||!value.body.items.every(item=>uuid.test(item.productId)&&Number.isInteger(item.quantity)&&item.quantity>=1&&item.quantity<=99&&typeof item.notes==='string'&&item.notes.length<=300))return null;
    if(value.body.receipt&&(!['BOLETA','FACTURA'].includes(value.body.receipt.kind)||Object.entries(value.body.receipt).some(([k,v])=>!['kind','name','dni','ruc','businessName','address'].includes(k)||typeof v!=='string'||v.length>250)))return null;
    if(value.method!==undefined&&!isPaymentMethod(value.method)||value.checkoutId!==undefined&&!uuid.test(value.checkoutId))return null;
    return {key:value.key,grantId:value.grantId,...(value.method?{method:value.method}:{}),...(value.checkoutId?{checkoutId:value.checkoutId}:{}),body:{...(value.body.receipt?{receipt:value.body.receipt}:{}),fulfillment:value.body.fulfillment,quoteHash:value.body.quoteHash,items:value.body.items.map(({productId,quantity,notes})=>({productId,quantity,notes}))}};
  }catch{return null;}
}
export function savePending(pending:PendingOrder){sessionStorage.setItem(STORAGE,JSON.stringify(pending));}
export function clearPending(key?:string){if(key&&loadPending()?.key!==key)return;sessionStorage.removeItem(STORAGE);}
