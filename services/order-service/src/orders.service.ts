import { InventoryService } from './inventory.service';
import { ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from './prisma.service';
import { UpstreamService, type Access } from './upstream.service';
import { CreateOrderDto, QuoteDto } from './dto';
import { canonical, cents, digest, transition, type Role } from './policy';
import { Prisma, type OrderStatus } from './generated/prisma/client';
import { recordTrackingChange } from './tracking-event';
export const orderInclude={items:{orderBy:{productId:'asc' as const}}};
export function serialize(value:unknown):unknown{return JSON.parse(JSON.stringify(value,(_key,v:unknown)=>typeof v==='bigint'?Number(v):v));}
export async function recordReady(tx: Prisma.TransactionClient, order: {id:string;tableId:string;tableNumber:number;fulfillment:string;updatedAt:Date}) {
  if (order.fulfillment !== 'DINE_IN') return;
  const eventId = randomUUID();
  const payload = {eventId,type:'order.ready',version:1,occurredAt:order.updatedAt.toISOString(),orderId:order.id,tableId:order.tableId,tableNumber:order.tableNumber};
  await tx.outboxEvent.create({data:{id:eventId,orderId:order.id,type:payload.type,payload}});
}
@Injectable()
export class OrdersService {
  constructor(private readonly prisma:PrismaService,private readonly upstream:UpstreamService,private readonly inventory:InventoryService){}
  async prepare(body:QuoteDto,access:Access){
    const input=canonical(body);
    if(input.fulfillment!==access.fulfillment)throw new UnauthorizedException('La modalidad debe coincidir con la autorización del personal');
    const items=await Promise.all(input.items.map(async item=>{
      const product=await this.upstream.product(item.productId);const unitPriceCents=cents(product.price);
      return {...item,name:product.name,unitPriceCents,subtotalCents:unitPriceCents*item.quantity};
    }));
    const totalCents=items.reduce((sum,item)=>sum+item.subtotalCents,0);
    if(!Number.isSafeInteger(totalCents))throw new ConflictException('Total fuera de rango');
    const snapshot={fulfillment:input.fulfillment,notes:input.notes,items,totalCents};
    return {...snapshot,quoteHash:digest({grantId:access.grantId,...snapshot}),tableNumber:access.tableNumber,grantId:access.grantId,expiresAt:access.expiresAt};
  }
  async quote(body:QuoteDto,token:string){
    const quote=await this.prepare(body,await this.upstream.access(token,'CREATE'));
    await this.inventory.check(quote.items);
    return quote;
  }
  async create(body:CreateOrderDto,token:string,key:string){
    const access=await this.upstream.access(token,'READ');const requestHash=digest({...canonical(body),quoteHash:body.quoteHash});
    const replay=async()=>{
      const existing=await this.prisma.order.findUnique({where:{clientGrantId_idempotencyKey:{clientGrantId:access.grantId,idempotencyKey:key}},include:orderInclude});
      if(!existing)return null;
      if(existing.requestHash!==requestHash)throw new ConflictException('La clave de idempotencia ya corresponde a otra selección');
      return {order:serialize(existing),replayed:true};
    };
    const existing=await replay();if(existing)return existing;
    throw new ConflictException({code:'PAYMENT_REQUIRED',message:'Revisa tu selección y completa el pago antes de enviar el pedido a cocina.'});
  }
  async get(id:string,token:string){
    const access=await this.upstream.access(token,'READ');
    const order=await this.prisma.order.findFirst({where:{id,clientGrantId:access.grantId},include:orderInclude});
    if(!order)throw new NotFoundException('Pedido no encontrado');return serialize(order);
  }
  async changeStatus(id:string,status:Exclude<OrderStatus,'PENDING'>,role:Role, fulfillment?: 'DINE_IN',idempotent=false){
    return this.prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id"=${id}::uuid FOR UPDATE`;
      const order=await tx.order.findUnique({where:{id}});if(!order || (fulfillment && order.fulfillment !== fulfillment))throw new NotFoundException();
      if(idempotent&&order.status===status)return serialize(await tx.order.findUniqueOrThrow({where:{id},include:orderInclude}));
      transition(order.status,status,role);
      const updated = await tx.order.update({where:{id},data:{status,version:{increment:1}},include:orderInclude});
      if (status === 'READY') await recordReady(tx, updated);
      await recordTrackingChange(tx,updated);
      return serialize(updated);
    });
  }
}
