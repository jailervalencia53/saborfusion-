import { baseUrl } from '@/lib/api';
import { validTrackedOrder,type TrackedOrder } from './model';
export class TrackingError extends Error{constructor(message:string,readonly status:number){super(message);}}
export async function getMyOrders(token:string,signal:AbortSignal){
  const orders=new Map<string,TrackedOrder>();let after:string|null=null;let expiresAt='';const seen=new Set<string>();
  do{
    let response:Response;
    try{response=await fetch(baseUrl+'/orders?limit=100'+(after?'&after='+encodeURIComponent(after):''),{headers:{Authorization:'Bearer '+token},cache:'no-store',signal});}
    catch{throw new TrackingError('No pudimos sincronizar tus pedidos. Conservamos la última información mientras vuelve la conexión.',0);}
    if(response.status===401||response.status===403)throw new TrackingError('Tu acceso venció o fue revocado. Solicita ayuda al personal para revisar tus pedidos.',response.status);
    if(!response.ok)throw new TrackingError('El seguimiento no está disponible. Vuelve a intentarlo.',response.status);
    const page=await response.json() as {data?:unknown[];next?:string|null;expiresAt?:string};
    if(!Array.isArray(page.data)||!page.data.every(validTrackedOrder)||!(page.next===null||typeof page.next==='string'&&/^[a-f0-9-]{36}$/i.test(page.next))||typeof page.expiresAt!=='string'||!Number.isFinite(Date.parse(page.expiresAt)))throw new TrackingError('La respuesta del seguimiento no es válida.',502);
    if(!expiresAt||Date.parse(page.expiresAt)<Date.parse(expiresAt))expiresAt=page.expiresAt;
    for(const row of page.data)orders.set(row.id,row);
    after=page.next;if(after&&seen.has(after))throw new TrackingError('No se pudo recuperar el historial completo.',502);if(after)seen.add(after);
  }while(after);
  return {orders:[...orders.values()].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id)),expiresAt};
}
