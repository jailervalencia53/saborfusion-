import Joi from 'joi';
export class PermanentEventError extends Error {}
export interface KitchenItem {productId:string;name:string;quantity:number;notes:string}
export interface OrderSnapshot {id:string;tableNumber:number;diningSessionId?:string;fulfillment:'DINE_IN'|'TAKEAWAY';status:'PENDING'|'ACCEPTED'|'PREPARING'|'READY'|'DELIVERED'|'CANCELLED';version:number;notes:string;items:KitchenItem[];createdAt:string}
const uuid=Joi.string().guid({version:['uuidv4']}).required();
const items=Joi.array().items(Joi.object({productId:uuid,name:Joi.string().max(150).required(),quantity:Joi.number().integer().min(1).max(99).required(),notes:Joi.string().max(300).allow('').default('')}).unknown(true)).min(1).max(50).unique('productId').required();
const snapshotSchema=Joi.object({id:uuid,diningSessionId:Joi.string().guid().optional(),tableNumber:Joi.number().integer().min(1).max(999).required(),fulfillment:Joi.string().valid('DINE_IN','TAKEAWAY').required(),status:Joi.string().valid('PENDING','ACCEPTED','PREPARING','READY','DELIVERED','CANCELLED').required(),version:Joi.number().integer().min(0).default(0),notes:Joi.string().max(300).allow('').default(''),items,createdAt:Joi.string().isoDate().required()}).unknown(true);
export function parseOrder(value:unknown):OrderSnapshot{
 const result=snapshotSchema.validate(value,{convert:false});if(result.error)throw new PermanentEventError('Invalid order snapshot');
 const order=result.value as OrderSnapshot;
 return {id:order.id,tableNumber:order.tableNumber,...(order.diningSessionId?{diningSessionId:order.diningSessionId}:{}),fulfillment:order.fulfillment,status:order.status,version:order.version??0,notes:order.notes??'',items:order.items.map(item=>({productId:item.productId,name:item.name,quantity:item.quantity,notes:item.notes??''})),createdAt:order.createdAt};
}
export function parseEvent(buffer:Buffer):{eventId:string;orderId:string}{
 if(buffer.length>262144)throw new PermanentEventError('Oversized event');
 let value:unknown;try{value=JSON.parse(buffer.toString());}catch{throw new PermanentEventError('Invalid JSON');}
 const result=Joi.object({eventId:uuid,type:Joi.string().valid('order.created').required(),version:Joi.number().valid(1).required(),occurredAt:Joi.string().isoDate().required(),order:snapshotSchema.required()}).unknown(false).validate(value,{convert:false});
 if(result.error)throw new PermanentEventError('Invalid event contract');
 const event=result.value as {eventId:string;order:OrderSnapshot};return {eventId:event.eventId,orderId:event.order.id};
}
export function projection(order:OrderSnapshot){return {id:order.id,tableNumber:order.tableNumber,fulfillment:order.fulfillment,status:order.status==='PREPARING'?'PREPARING' as const:['READY','DELIVERED'].includes(order.status)?'READY' as const:'PENDING' as const,orderStatus:order.status,orderVersion:order.version,active:!['DELIVERED','CANCELLED'].includes(order.status),notes:order.notes,items:order.items,orderedAt:new Date(order.createdAt)};}
