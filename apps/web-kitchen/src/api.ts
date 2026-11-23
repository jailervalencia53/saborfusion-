export interface Ticket {id:string;tableNumber:number;fulfillment:'DINE_IN'|'TAKEAWAY';status:'PENDING'|'PREPARING'|'READY';orderStatus:string;orderVersion:number;notes:string;items:{productId:string;name:string;quantity:number;notes:string}[];orderedAt:string;active:boolean}
export interface Snapshot {data:Ticket[];sourceAvailable:boolean;brokerConnected:boolean;lastSync:string|null}
export class KitchenError extends Error {constructor(message:string,readonly status:number){super(message);}}
export async function kitchenRequest<T>(path:string,token?:string,method='GET',body?:unknown):Promise<T>{
 let response:Response;try{response=await fetch('/api/kitchen'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(22000)});}catch{throw new KitchenError('No se pudo conectar. Los tickets se conservan; sincroniza antes de continuar.',0);}
 if(response.status===204)return undefined as T;
 const value:unknown=await response.json();if(!response.ok){const message=(value as {message?:unknown}).message;throw new KitchenError(typeof message==='string'?message:'No se pudo completar la operación',response.status);}return value as T;
}
export function elapsed(orderedAt:string,now=Date.now()){return Math.max(0,Math.floor((now-new Date(orderedAt).getTime())/60000));}
export function validSnapshot(value:Snapshot){return Array.isArray(value.data)&&typeof value.sourceAvailable==='boolean'&&typeof value.brokerConnected==='boolean'&&value.data.every(ticket=>typeof ticket.id==='string'&&Number.isInteger(ticket.tableNumber)&&['PENDING','PREPARING','READY'].includes(ticket.status)&&Number.isInteger(ticket.orderVersion)&&Array.isArray(ticket.items)&&ticket.items.every(item=>typeof item.name==='string'&&Number.isInteger(item.quantity)&&item.quantity>0&&typeof item.notes==='string')&&Number.isFinite(Date.parse(ticket.orderedAt)));}
