export interface CashItem {name:string;quantity:number;notes:string}
export interface CashPayment {id:string;kind:'CHECKOUT'|'PART';tableId:string;tableNumber:number;sessionId:string;totalCents:string;method:string;status:string;createdAt:string;expiresAt:string;items:CashItem[];notes:string}
export interface CashOrder {id:string;status:string;fulfillment?:'DINE_IN'|'TAKEAWAY';tableNumber:number;totalCents:string;createdAt:string;notes:string;paid:boolean;items:CashItem[]}
export interface CashTable {table:{id:string;number:number;capacity:number;active:boolean;status:string;session:{id:string;expiresAt:string}|null};account:{totalCents:string;paidCents:string;balanceCents:string;unverifiedCents:string;inconsistencies:unknown[]}|null;paidMethods:string[];pending:CashPayment[];orders:CashOrder[]}
export interface CashSnapshot {data:CashTable[];syncedAt:string;brokerConnected?:boolean}
export const methodNames:Record<string,string>={CASH:'Efectivo',YAPE:'Yape',PLIN:'Plin',CARD:'Tarjeta',DEMO_DIGITAL:'Digital simulado'};
export const tableLabels:Record<string,string>={FREE:'Libre',CONSUMING:'Consumiendo',PENDING:'Pago pendiente',PARTIAL:'Pago parcial',PAID:'Pagado',RELEASE:'Listo para liberar',REVIEW:'Revisar cuenta',INACTIVE:'Fuera de servicio'};
export function tableAmounts(row:CashTable){const pending=row.pending.filter(p=>p.kind==='CHECKOUT').reduce((s,p)=>s+BigInt(p.totalCents),0n);return {total:BigInt(row.account?.totalCents??'0')+pending,paid:BigInt(row.account?.paidCents??'0'),balance:BigInt(row.account?.balanceCents??'0')+pending};}
export function tableState(row:CashTable){
 if(!row.table.active)return 'INACTIVE';if(!row.table.session)return 'FREE';
 const {total,paid,balance}=tableAmounts(row);
 if(row.account?.inconsistencies.length||BigInt(row.account?.unverifiedCents??'0')>0n)return 'REVIEW';
 if(balance>0n)return paid>0n?'PARTIAL':'PENDING';
 if(total>0n&&row.orders.length>0&&row.orders.every(o=>o.status==='DELIVERED'))return 'RELEASE';
 return total>0n?'PAID':'CONSUMING';
}
export function paymentMethods(methods:string[]){return [...new Set(methods)].map(m=>methodNames[m]??'Método sin identificar').join(' + ')||'Sin pagos registrados';}
export function cashReceived(text:string){if(!/^(?:0|[1-9]\d{0,12})(?:[.,]\d{1,2})?$/.test(text))return null;const [whole,fraction='']=text.replace(',','.').split('.');const cents=BigInt(whole!)*100n+BigInt(fraction.padEnd(2,'0'));return cents<=BigInt(Number.MAX_SAFE_INTEGER)?cents:null;}
export function validCashSnapshot(value:CashSnapshot){return value&&Array.isArray(value.data)&&Number.isFinite(Date.parse(value.syncedAt))&&value.data.every(row=>typeof row.table?.id==='string'&&Number.isInteger(row.table.number)&&Array.isArray(row.orders)&&Array.isArray(row.pending)&&Array.isArray(row.paidMethods)&&(!row.account||['totalCents','paidCents','balanceCents','unverifiedCents'].every(k=>/^\d{1,19}$/.test(String(row.account![k as keyof NonNullable<CashTable['account']>]))))&&row.pending.every(p=>/^\d{1,19}$/.test(p.totalCents)&&Array.isArray(p.items)));}
