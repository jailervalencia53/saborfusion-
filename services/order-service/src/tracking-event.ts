import { randomUUID } from 'node:crypto';
import type { Prisma, OrderStatus } from './generated/prisma/client';

export async function recordTrackingChange(tx:Prisma.TransactionClient,order:{id:string;clientGrantId:string;status:OrderStatus;version:number;updatedAt:Date}){
  const eventId=randomUUID();
  await tx.orderStatusEvent.create({data:{id:eventId,orderId:order.id,status:order.status,version:order.version,occurredAt:order.updatedAt}});
  await tx.outboxEvent.create({data:{id:eventId,orderId:order.id,type:'order.tracking.changed',payload:{eventId,type:'order.tracking.changed',version:1,orderId:order.id,clientGrantId:order.clientGrantId,orderVersion:order.version,occurredAt:order.updatedAt.toISOString()}}});
}
