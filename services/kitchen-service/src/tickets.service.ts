import { ConflictException, Injectable, OnModuleInit, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from './prisma.service';
import { KitchenGateway } from './kitchen.gateway';
import { OrderClient,OrderConflict } from './order-client';
import { TableSessionsClient } from './table-sessions-client';
import { PermanentEventError,projection,type OrderSnapshot } from './contracts';
import type { Prisma } from './generated/prisma/client';
import { randomUUID } from 'node:crypto';
@Injectable()
export class TicketsService implements OnModuleInit,OnModuleDestroy {
 private closedSessionTickets = new Set<string>();
 private syncing:Promise<void>|null=null;private timer?:NodeJS.Timeout;sourceAvailable=false;lastSync:string|null=null;
 constructor(private readonly db:PrismaService,private readonly orders:OrderClient,private readonly gateway:KitchenGateway,private readonly config:ConfigService,private readonly sessions:TableSessionsClient){}
 onModuleInit(){if(this.config.get<number>('KITCHEN_SYNC_INTERVAL_MS')!>0){this.timer=setInterval(()=>void this.reconcile().catch(()=>{}),this.config.getOrThrow<number>('KITCHEN_SYNC_INTERVAL_MS'));this.timer.unref();void this.reconcile().catch(()=>{});}}
 async onModuleDestroy(){if(this.timer)clearInterval(this.timer);await this.syncing?.catch(()=>{});}
 async persist(order:OrderSnapshot,eventId?:string){
  const data={...projection(order),items:projection(order).items as unknown as Prisma.InputJsonValue};
  const changed=await this.db.$transaction(async tx=>{
   if(eventId){const inbox=await tx.inboxEvent.findUnique({where:{id:eventId}});if(inbox){if(inbox.orderId!==order.id)throw new PermanentEventError('Event identity collision');return false;}}
   const existing=await tx.kitchenTicket.findUnique({where:{id:order.id}});
   const saved=await tx.kitchenTicket.upsert({where:{id:order.id},create:{...data,receivedAt:new Date()},update:{}});
   if(!existing&&saved.receivedAt)await tx.receiptOutbox.createMany({data:[{id:randomUUID(),orderId:order.id,occurredAt:saved.receivedAt}],skipDuplicates:true});
   const updated=await tx.kitchenTicket.updateMany({where:{id:order.id,orderVersion:{lt:order.version}},data});
   if(eventId){await tx.inboxEvent.createMany({data:[{id:eventId,orderId:order.id}],skipDuplicates:true});const inbox=await tx.inboxEvent.findUniqueOrThrow({where:{id:eventId}});if(inbox.orderId!==order.id)throw new PermanentEventError('Event identity collision');}
   return !existing||updated.count>0;
  });
  if(changed)this.gateway.changed(order.id,order.version);
 }
 async consume(event:{eventId:string;orderId:string}){
  const existing=await this.db.inboxEvent.findUnique({where:{id:event.eventId}});
  if(existing){if(existing.orderId!==event.orderId)throw new PermanentEventError('Event identity collision');return;}
  const order=await this.orders.get(event.orderId);await this.persist(order,event.eventId);
 }
 reconcile(){
  if(this.syncing)return this.syncing;
  this.syncing=(async()=>{let after:string|undefined;const seen=new Set<string>();
   const diningOrders = new Map<string, {sessionId: string; version: number}>();
   try{
   do{const page=await this.orders.page(after);for(const order of page.data){
    await this.persist(order);
    if (order.fulfillment === 'DINE_IN' && order.diningSessionId && order.status !== 'DELIVERED' && order.status !== 'CANCELLED') {
     diningOrders.set(order.id, {sessionId:order.diningSessionId, version:order.version});
    }
   }if(page.next&&seen.has(page.next))throw new Error('Repeated cursor');if(page.next)seen.add(page.next);after=page.next??undefined;}while(after);
   const open = await this.sessions.openIds();
   if (open) {
    const closed = new Set<string>();
    for (const [id, order] of diningOrders) if (!open.has(order.sessionId)) closed.add(id);
    const previous = this.closedSessionTickets;
    this.closedSessionTickets = closed;
    const changed = [...diningOrders].find(([id]) => previous.has(id) !== closed.has(id));
    if (changed) this.gateway.changed(changed[0], changed[1].version);
   }
   this.sourceAvailable=true;this.lastSync=new Date().toISOString();
  }catch(error){this.sourceAvailable=false;throw error;}finally{this.syncing=null;}})();return this.syncing;
 }
 async list(){
  await this.reconcile().catch(()=>{});
  const data = await this.db.kitchenTicket.findMany({where:{active:true},orderBy:[{orderedAt:'asc'},{id:'asc'}]});
  return {data:data.filter(ticket => !this.closedSessionTickets.has(ticket.id)),sourceAvailable:this.sourceAvailable,lastSync:this.lastSync};
 }
 async change(id:string,status:'PREPARING'|'READY',expectedVersion:number){
  // Check the exact session before acting on a ticket that may still be on screen.
  await this.reconcile().catch(() => { throw new ServiceUnavailableException('No se pudo verificar el pase de cocina'); });
  if (this.closedSessionTickets.has(id)) throw new ConflictException('La sesión de esta mesa ya está cerrada');
  try{const order=await this.orders.status(id,status,expectedVersion);await this.persist(order);this.sourceAvailable=true;return await this.db.kitchenTicket.findUniqueOrThrow({where:{id}});}
  catch(error){
   if(error instanceof OrderConflict){await this.persist(error.current);throw new ConflictException(error.message);}
   this.sourceAvailable=false;throw new ServiceUnavailableException('Cambio sin confirmar. Sincroniza antes de volver a intentarlo; no se revertirá un cambio ya guardado en pedidos.');
  }
 }
}
