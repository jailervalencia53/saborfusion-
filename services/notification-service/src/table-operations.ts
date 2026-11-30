import { BadRequestException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import Joi from 'joi';

export type InternalRequest=(service:'TABLE'|'ORDER',path:string,method?:string,body?:unknown)=>Promise<unknown>;

export function openWaiterTable(id:string,body:unknown,request:InternalRequest){
  const result=Joi.object({guestCount:Joi.number().integer().min(1).max(30).required()}).required().validate(body,{convert:false});
  if(result.error)throw new BadRequestException('Indica una cantidad entera de personas; no se admiten campos adicionales');
  return request('TABLE',`/internal/staff/tables/${id}/sessions`,'POST',result.value);
}
export function updateWaiterGuests(id:string,sessionId:string,body:unknown,request:InternalRequest){
  const result=Joi.object({guestCount:Joi.number().integer().min(1).max(30).required()}).required().validate(body,{convert:false});
  if(result.error)throw new BadRequestException('Indica una cantidad entera de personas; no se admiten campos adicionales');
  return request('TABLE',`/internal/staff/tables/${id}/sessions/${sessionId}/guests`,'PATCH',result.value);
}

export async function closeWaiterTable(id:string,sessionId:string,request:InternalRequest){
  const tables=await request('TABLE','/internal/staff/tables') as {data?:{id:string;session:{id:string}|null}[]}|null;
  if(!Array.isArray(tables?.data))throw new ServiceUnavailableException('No se pudieron comprobar las mesas');
  const table=tables.data.find(table=>table.id===id);
  if(!table||table.session?.id!==sessionId)throw new ConflictException('La sesión de esta mesa cambió. Actualiza la vista.');
  let after:string|undefined;const seen=new Set<string>();
  do {
    const query=new URLSearchParams({tableId:id,...(after?{after}:{})});
    const page=await request('ORDER','/internal/staff/orders?'+query) as {data?:{diningSessionId:string;status:string}[];next?:string|null}|null;
    if(!Array.isArray(page?.data)||!(page.next===null||typeof page.next==='string'))throw new ServiceUnavailableException('No se pudieron comprobar los pedidos');
    if(page.data.some(order=>order.diningSessionId===sessionId&&!['DELIVERED','CANCELLED'].includes(order.status)))throw new ConflictException('Hay pedidos de esta visita pendientes por atender. Completa las entregas antes de cerrar la mesa.');
    if(page.next&&seen.has(page.next))throw new ServiceUnavailableException('No se pudieron comprobar todos los pedidos');
    after=page.next??undefined;if(after)seen.add(after);
  }while(after);
  // Order serializes closure against checkout creation and payment commits.
  const gate=await request('ORDER',`/internal/staff/tables/${id}/sessions/${sessionId}/close-check`,'POST') as {safeToClose?:boolean}|null;
  if(gate?.safeToClose!==true)throw new ServiceUnavailableException('No se pudo bloquear la visita para el cierre');
  return request('TABLE',`/internal/staff/tables/${id}/sessions/${sessionId}/close`,'POST');
}
