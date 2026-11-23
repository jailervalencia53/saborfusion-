import {BadRequestException,ConflictException,ForbiddenException} from '@nestjs/common';
import {createHash} from 'node:crypto';
import type {OrderStatus} from './generated/prisma/client';
import type {QuoteDto} from './dto';
export const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function cents(price:string):number{
 if(!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(price))throw new BadRequestException('Precio de producto inválido');
 const [whole,fraction='']=price.split('.');const value=Number(whole)*100+Number(fraction.padEnd(2,'0'));if(value<=0)throw new BadRequestException('Precio inválido');return value;
}
export function canonical(body:QuoteDto){
 if(new Set(body.items.map(item=>item.productId)).size!==body.items.length)throw new BadRequestException('No repetir productos');
 return {fulfillment:body.fulfillment,notes:(body.notes??'').trim(),items:body.items.map(item=>({productId:item.productId,quantity:item.quantity,notes:(item.notes??'').trim()})).sort((a,b)=>a.productId.localeCompare(b.productId))};
}
export type Role='manager'|'preparer'|'delivery';
export function transition(from:OrderStatus,to:OrderStatus,role:Role){
 const allowed:Partial<Record<OrderStatus,OrderStatus[]>>={PENDING:['ACCEPTED','CANCELLED'],ACCEPTED:['PREPARING','CANCELLED'],PREPARING:['READY','CANCELLED'],READY:['DELIVERED','CANCELLED']};
 const required=to==='PREPARING'||to==='READY'?'preparer':to==='DELIVERED'?'delivery':'manager';
 if(role!==required)throw new ForbiddenException('Permiso insuficiente');
 if(!allowed[from]?.includes(to))throw new ConflictException('Transición no permitida');
}
