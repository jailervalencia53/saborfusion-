import { InventoryService } from './inventory.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { PrismaService } from './prisma.service';
import { OrdersService, orderInclude, serialize } from './orders.service';
import { UpstreamService } from './upstream.service';
import { canonical, digest } from './policy';
import { recordTrackingChange } from './tracking-event';
import { CreateOrderDto } from './dto';
import { cashierChanged, type CashierSettlement } from './cashier-event';
import { Prisma, type Checkout, type CheckoutMethod } from './generated/prisma/client';
import { BillingService } from './billing/billing.service';
import { receiver,type IssueDocumentDto } from './billing/contracts';

export type CheckoutInput=CreateOrderDto & {method:CheckoutMethod;receipt?:IssueDocumentDto};
@Injectable()
export class CheckoutService {
  constructor(private readonly db:PrismaService,private readonly orders:OrdersService,private readonly upstream:UpstreamService,private readonly config:ConfigService,private readonly billing:BillingService,private readonly inventory:InventoryService){}

  private async gate(tx:Prisma.TransactionClient,sessionId:string,allowBlocked=false){
    await tx.$executeRaw`INSERT INTO "SessionCheckoutGate" ("sessionId") VALUES (${sessionId}::uuid) ON CONFLICT DO NOTHING`;
    const [gate]=await tx.$queryRaw<{blocked:boolean}[]>`SELECT blocked FROM "SessionCheckoutGate" WHERE "sessionId"=${sessionId}::uuid FOR UPDATE`;
    if(gate?.blocked&&!allowBlocked)throw new ConflictException('El mozo está cerrando esta visita. No se puede iniciar otro pago.');
  }
  private receipt(row:Checkout){
    const {request:_request,requestHash:_hash,...safe}=row;
    return serialize({...safe,status:row.status==='PENDING'&&row.expiresAt<=new Date()?'EXPIRED':row.status});
  }
  private async result(row:Checkout,replayed=false){
    const order=row.orderId?await this.db.order.findUniqueOrThrow({where:{id:row.orderId},include:orderInclude}):null;
    const shared=await this.db.sharedCharge.findUnique({where:{id:row.id},select:{id:true,status:true}});
    return {checkout:this.receipt(row),order:serialize(order),replayed,...(shared?{shared}:{})};
  }
  private async find(id:string,grantId?:string){
    const row=await this.db.checkout.findFirst({where:{id,...(grantId?{clientGrantId:grantId}:{})}});
    if(!row)throw new NotFoundException('Solicitud de pago no encontrada');return row;
  }
  async get(id:string,token:string){const access=await this.upstream.access(token,'READ');return this.result(await this.find(id,access.grantId));}
  async create(body:CheckoutInput,token:string,key:string){
    const access=await this.upstream.access(token,'READ');
    const input={...canonical(body),quoteHash:body.quoteHash,...(body.receipt?{receipt:body.receipt}:{})};
    const requestHash=digest({...input,method:body.method});
    const existing=await this.db.checkout.findUnique({where:{clientGrantId_idempotencyKey:{clientGrantId:access.grantId,idempotencyKey:key}}});
    if(existing){if(existing.requestHash!==requestHash)throw new ConflictException('La clave ya corresponde a otro pago');return this.result(existing,true);}
    await this.upstream.access(token,'CREATE');
    const snapshot=await this.orders.prepare(body,access);
    receiver(body.receipt??{kind:'BOLETA'},BigInt(snapshot.totalCents),this.config);
    if(snapshot.quoteHash!==body.quoteHash)throw new ConflictException({code:'PRICE_CHANGED',message:'Los precios cambiaron. Revisa de nuevo la selección.'});
    const expiresAt=new Date(Math.min(Date.parse(access.expiresAt),Date.now()+this.config.getOrThrow<number>('CHECKOUT_TTL_MINUTES')*60_000));
    try{
      const created=await this.db.$transaction(async tx=>{
        await this.gate(tx,access.diningSessionId);
        const same=await tx.checkout.findUnique({where:{clientGrantId_idempotencyKey:{clientGrantId:access.grantId,idempotencyKey:key}}});
        if(same){if(same.requestHash!==requestHash)throw new ConflictException('La clave ya corresponde a otro pago');return same;}
        const outstanding=await tx.checkout.findFirst({where:{clientGrantId:access.grantId,status:'PENDING',expiresAt:{gt:new Date()}}});
        if(outstanding)throw new ConflictException('Ya tienes una solicitud de pago pendiente. Recupérala o cancélala antes de iniciar otra.');
        if(await tx.order.findUnique({where:{clientGrantId_idempotencyKey:{clientGrantId:access.grantId,idempotencyKey:key}}}))throw new ConflictException('Esta clave ya corresponde a un pedido anterior');
        await this.inventory.lock(tx,snapshot.items);
        await this.inventory.check(snapshot.items,tx);
        if(expiresAt<=new Date())throw new ConflictException('La autorización de compra venció.');
        const row=await tx.checkout.create({data:{id:randomUUID(),clientGrantId:access.grantId,diningSessionId:access.diningSessionId,tableId:access.tableId,tableNumber:access.tableNumber,method:body.method,totalCents:BigInt(snapshot.totalCents),request:input as unknown as Prisma.InputJsonValue,snapshot:snapshot as Prisma.InputJsonValue,requestHash,idempotencyKey:key,expiresAt}});
        await cashierChanged(tx,row.id);return row;
      });return this.result(created);
    }catch(error){
      if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002'){
        const replay=await this.db.checkout.findUniqueOrThrow({where:{clientGrantId_idempotencyKey:{clientGrantId:access.grantId,idempotencyKey:key}}});
        if(replay.requestHash!==requestHash)throw new ConflictException('La clave ya corresponde a otro pago');
        return this.result(replay,true);
      }
      throw error;
    }
  }
  async cashierPay(id:string,settlement:CashierSettlement){const row=await this.find(id);return this.pay(id,row.method,undefined,settlement.receivedCents,settlement);}
  async pay(id:string,method:CheckoutMethod,grantId?:string,receivedCents?:number,settlement?:CashierSettlement){
    const row=await this.find(id,grantId);
    if(await this.db.sharedCharge.findUnique({where:{id}}))throw new ConflictException('Esta seleccion se paga desde la cuenta compartida.');
    if(row.method!==method)throw new ConflictException('El método de pago no coincide');
    if(row.status==='PAID')return this.result(row,true);
    if(row.status!=='PENDING'||row.expiresAt<=new Date())throw new ConflictException('La solicitud venció o fue cancelada. No registres el cobro.');
    const cash=settlement?settlement.method==='CASH':method==='CASH';
    if(cash&&(!Number.isSafeInteger(receivedCents)||BigInt(receivedCents!)<row.totalCents))throw new BadRequestException('El efectivo recibido debe cubrir el total exacto o un importe mayor');
    const access=await this.upstream.accessById(row.clientGrantId,'CREATE');
    const input=row.request as unknown as CheckoutInput;
    const quote=await this.orders.prepare(input,access);
    if(quote.quoteHash!==input.quoteHash)throw new ConflictException({code:'PRICE_CHANGED',message:'La carta cambió antes del pago. Cancela y revisa una nueva selección.'});
    const result=await this.db.$transaction(async tx=>{
      await this.gate(tx,row.diningSessionId);
      await tx.$queryRaw`SELECT id FROM "Checkout" WHERE id=${id}::uuid FOR UPDATE`;
      const current=await tx.checkout.findUniqueOrThrow({where:{id}});
      if(current.status==='PAID')return {row:current,replayed:true};
      if(await tx.sharedCharge.findUnique({where:{id}}))throw new ConflictException('La selección se compartió. Actualiza la cuenta antes de cobrar.');
      await this.inventory.lock(tx,quote.items);
      if(current.status!=='PENDING'||current.expiresAt<=new Date()||Date.parse(access.expiresAt)<=Date.now())throw new ConflictException('La solicitud de pago ya no está vigente');
      await this.inventory.consume(tx,quote.items);
      const created=await tx.order.create({data:{id:randomUUID(),clientGrantId:row.clientGrantId,diningSessionId:row.diningSessionId,tableId:row.tableId,tableNumber:row.tableNumber,fulfillment:quote.fulfillment,notes:quote.notes,totalCents:BigInt(quote.totalCents),idempotencyKey:row.idempotencyKey,requestHash:digest({...canonical(input),quoteHash:input.quoteHash}),items:{create:quote.items.map(item=>({...item,id:randomUUID(),unitPriceCents:BigInt(item.unitPriceCents),subtotalCents:BigInt(item.subtotalCents)}))}},include:orderInclude});
      const eventId=randomUUID();
      await tx.outboxEvent.create({data:{id:eventId,orderId:created.id,type:'order.created',payload:{eventId,type:'order.created',version:1,occurredAt:created.createdAt.toISOString(),order:serialize(created)} as Prisma.InputJsonValue}});
      const paid=await tx.checkout.update({where:{id},data:{status:'PAID',orderId:created.id,paidAt:new Date(),...(settlement?{settledMethod:settlement.method}:{}),...(cash?{receivedCents:BigInt(receivedCents!),changeCents:BigInt(receivedCents!)-current.totalCents}:{})}});
      await this.billing.issuePayment(tx,created.id,input.receipt??{kind:'BOLETA'},row.clientGrantId,paid.id);
      await cashierChanged(tx,created.id);
      await recordTrackingChange(tx,created);
      return {row:paid,replayed:false};
    });return this.result(result.row,result.replayed);
  }
  async demoPay(id:string,token:string){
    const access=await this.upstream.access(token,'READ');
    const row=await this.find(id,access.grantId);
    if(row.method==='CASH')throw new ConflictException('El efectivo requiere confirmación del personal.');
    return this.pay(id,row.method,access.grantId);
  }
  async cancel(id:string,token:string){
    const access=await this.upstream.access(token,'READ');const row=await this.find(id,access.grantId);
    const cancelled=await this.db.$transaction(async tx=>{
      await this.gate(tx,row.diningSessionId,true);
      await tx.$queryRaw`SELECT id FROM "Checkout" WHERE id=${id}::uuid FOR UPDATE`;
      const current=await tx.checkout.findUniqueOrThrow({where:{id}});
      if(current.status==='PAID')return current;
      await cashierChanged(tx,id);
      return tx.checkout.update({where:{id},data:{status:current.expiresAt<=new Date()?'EXPIRED':'CANCELLED'}});
    });return this.result(cancelled);
  }
  async pending(tableId:string,after?:string){
    const data=await this.db.checkout.findMany({where:{tableId,status:'PENDING',expiresAt:{gt:new Date()},...(after?{id:{gt:after}}:{})},orderBy:{id:'asc'},take:100});
    return {data:data.map(row=>this.receipt(row)),next:data.length===100?data.at(-1)!.id:null};
  }
  async closeGate(tableId:string,sessionId:string){
    return this.db.$transaction(async tx=>{
      await this.gate(tx,sessionId,true);
      const orders=await tx.order.count({where:{tableId,diningSessionId:sessionId,status:{notIn:['DELIVERED','CANCELLED']}}});
      const pending=await tx.checkout.count({where:{tableId,diningSessionId:sessionId,status:'PENDING',expiresAt:{gt:new Date()}}});
      const shared=await tx.sharedCharge.count({where:{sessionId,tableId,status:'OPEN'}});
      if(orders||pending||shared)throw new ConflictException('Hay pedidos o pagos pendientes en esta visita. Atiéndelos antes de cerrar la mesa.');
      await tx.sessionCheckoutGate.update({where:{sessionId},data:{blocked:true}});
      return {safeToClose:true};
    });
  }
}
