import { InventoryService } from '../inventory.service';
import { isNamedDigitalPayment } from '../payment-methods';
import {receiver,type IssueDocumentDto} from '../billing/contracts';
import { BadRequestException,ConflictException,Injectable,NotFoundException,UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma.service';
import { UpstreamService,type Access } from '../upstream.service';
import { BillingService } from '../billing/billing.service';
import { OrdersService,orderInclude,serialize } from '../orders.service';
import { Prisma } from '../generated/prisma/client';
import { digest } from '../policy';
import { recordTrackingChange } from '../tracking-event';
import { equalParts,type PlanDto } from './contracts';
import { cashierChanged,type CashierSettlement } from '../cashier-event';
type Tx=Prisma.TransactionClient;
const active=['AVAILABLE','RESERVED','PAID'];
@Injectable()
export class AccountsService {
 constructor(private readonly db:PrismaService,private readonly upstream:UpstreamService,private readonly orders:OrdersService,private readonly billing:BillingService,private readonly config:ConfigService,private readonly inventory:InventoryService){}
 private async lock(tx:Tx,sessionId:string,closed=false){
  await tx.$executeRaw`INSERT INTO "SessionCheckoutGate" ("sessionId") VALUES (${sessionId}::uuid) ON CONFLICT DO NOTHING`;
  const [gate]=await tx.$queryRaw<{blocked:boolean}[]>`SELECT blocked FROM "SessionCheckoutGate" WHERE "sessionId"=${sessionId}::uuid FOR UPDATE`;
  if(gate?.blocked&&!closed)throw new ConflictException('La visita está cerrada o en proceso de cierre.');
  const expired=await tx.sharedPart.findMany({where:{sessionId,status:{in:['AVAILABLE','RESERVED']},expiresAt:{lte:new Date()}},select:{id:true}});
  if(expired.length){await tx.sharedPart.updateMany({where:{id:{in:expired.map(p=>p.id)}},data:{status:'EXPIRED'}});await tx.sharedOperation.create({data:{id:randomUUID(),sessionId,actor:'SYSTEM',key:randomUUID(),hash:digest(expired),action:'EXPIRED',result:{partIds:expired.map(p=>p.id)}}});}
  return gate?.blocked??false;
 }
 private async mutate(access:Pick<Access,'grantId'|'diningSessionId'>,actor:string,key:string,action:string,input:unknown,work:(tx:Tx)=>Promise<unknown>){
  const hash=digest({action,input});
  return this.db.$transaction(async tx=>{
   await this.lock(tx,access.diningSessionId);
   const prior=await tx.sharedOperation.findUnique({where:{actor_key:{actor,key}}});
   if(prior){if(prior.hash!==hash)throw new ConflictException('La clave corresponde a otra operación.');return prior.result;}
   const result=await work(tx);
   const json=JSON.parse(JSON.stringify(result,(_,value:unknown)=>typeof value==='bigint'?value.toString():value)) as Prisma.InputJsonValue;
   await tx.sharedOperation.create({data:{id:randomUUID(),sessionId:access.diningSessionId,actor,key,hash,action,result:json}});
   await cashierChanged(tx,access.diningSessionId);
   return json;
  },{timeout:20000}).catch(async error=>{
   // The failed financial transaction is rolled back. Record only a safe audit code,
   // without consuming its retry key or storing credentials, prices or personal data.
   await this.db.sharedOperation.create({data:{id:randomUUID(),sessionId:access.diningSessionId,actor,key:randomUUID(),hash,action:'ERROR',result:{action,requestKey:key,code:error instanceof ConflictException?'CONFLICT':error instanceof BadRequestException?'INVALID_REQUEST':'FAILED'}}}).catch(()=>undefined);
   throw error;
  });
 }
 async publish(id:string,token:string,key:string){
  const access=await this.upstream.access(token,'CREATE');
  const checkout=await this.db.checkout.findFirst({where:{id,clientGrantId:access.grantId,diningSessionId:access.diningSessionId}});if(!checkout)throw new NotFoundException();
  const quote=checkout.snapshot as Awaited<ReturnType<OrdersService['prepare']>>;
  if(quote.items.reduce((sum,item)=>sum+item.quantity,0)>100)throw new BadRequestException('Una selección compartida admite hasta 100 unidades. Divide el carrito en selecciones menores.');
  if(!await this.db.sharedCharge.findUnique({where:{id}})){
   if(checkout.status!=='PENDING'||checkout.expiresAt<=new Date())throw new ConflictException('La selección ya no está pendiente.');
   const fresh=await this.orders.prepare(checkout.request as unknown as Parameters<OrdersService['prepare']>[0],access);
   if(fresh.quoteHash!==quote.quoteHash)throw new ConflictException('La carta cambió; revisa otra selección antes de compartirla.');
  }
  return this.mutate(access,'CLIENT:'+access.grantId,key,'SHARE',{id},async tx=>{
   const prior=await tx.sharedCharge.findUnique({where:{id}});if(prior)return {chargeId:prior.id,shared:true};
   await this.inventory.lock(tx,quote.items);
   const current=await tx.checkout.findUniqueOrThrow({where:{id}});
   if(current.status!=='PENDING'||current.expiresAt<=new Date())throw new ConflictException('La selección venció o ya fue procesada.');
   await tx.sharedCharge.create({data:{id,sessionId:access.diningSessionId,tableId:access.tableId,tableNumber:access.tableNumber,ownerGrantId:access.grantId,totalCents:current.totalCents,units:{create:quote.items.flatMap(item=>Array.from({length:item.quantity},(_,i)=>({id:randomUUID(),productId:item.productId,name:item.name,ordinal:i+1,priceCents:BigInt(item.unitPriceCents)})))}}});
   // No payment, order, or kitchen event is created by sharing.
   await tx.checkout.update({where:{id},data:{status:'CANCELLED'}});
   return {chargeId:id,shared:true};
  });
 }
 private async units(tx:Tx,sessionId:string){
  const units=await tx.sharedUnit.findMany({where:{charge:{sessionId,status:'OPEN'}},include:{allocations:{where:{part:{status:{in:active}}}}},orderBy:[{chargeId:'asc'},{productId:'asc'},{ordinal:'asc'}]});
  return units.map(u=>({...u,remaining:u.priceCents-u.allocations.reduce((s,a)=>s+a.amountCents,0n)}));
 }
 async plan(body:PlanDto,token:string,key:string){
  const access=await this.upstream.access(token,'CREATE');
  const table=await this.billing.visit(access.tableId,access.diningSessionId);
  const capacity=(table as typeof table&{capacity?:number}).capacity??30;
  if(body.people&&body.people>capacity)throw new BadRequestException('La división supera la capacidad de la mesa.');
  if(body.mode==='EQUAL'&&!body.people||body.mode==='AMOUNT'&&!body.amountCents||body.mode==='PRODUCT'&&!body.unitIds?.length)throw new BadRequestException('Completa las opciones de división.');
  if(body.unitIds&&body.mode!=='PRODUCT'||body.amountCents&&body.mode!=='AMOUNT'||body.people&&!['EQUAL','PRODUCT'].includes(body.mode))throw new BadRequestException('Las opciones no corresponden a la modalidad.');
  return this.mutate(access,'CLIENT:'+access.grantId,key,'PLAN',body,async tx=>{
   let units=(await this.units(tx,access.diningSessionId)).filter(u=>u.remaining>0n);
   if(body.mode==='PRODUCT'){
    if(new Set(body.unitIds).size!==body.unitIds!.length)throw new BadRequestException('No repitas unidades.');
    units=units.filter(u=>body.unitIds!.includes(u.id));if(units.length!==body.unitIds!.length)throw new ConflictException('Una unidad ya está asignada o no pertenece a la visita. Actualiza la cuenta.');
   }
   const available=units.reduce((s,u)=>s+u.remaining,0n);
   if(!available)throw new ConflictException('No hay saldo libre para reservar. Puede estar pagado o reservado por otra persona.');
   const total=body.mode==='AMOUNT'?BigInt(body.amountCents!):available;
   if(total>available)throw new ConflictException('El importe supera el saldo libre.');
   if(body.people&&total<BigInt(body.people))throw new BadRequestException('No se puede dividir este saldo en partes positivas.');
   const amounts=body.people?equalParts(total,body.people):[total],planId=randomUUID();
   if(await tx.sharedPart.count({where:{sessionId:access.diningSessionId,status:{in:['AVAILABLE','RESERVED']}}})+amounts.length>100)throw new ConflictException('Hay demasiadas partes pendientes. Cancela o espera a que venzan antes de crear más.');
   const expiresAt=new Date(Math.min(Date.parse(access.expiresAt),Date.now()+this.config.get<number>('ACCOUNT_RESERVATION_MINUTES',5)*60000));
   const parts=[];
   for(const amount of amounts){
    const part=await tx.sharedPart.create({data:{id:randomUUID(),sessionId:access.diningSessionId,planId,creatorGrantId:access.grantId,amountCents:amount,expiresAt}});
    let left=amount;
    for(const unit of units){if(!left)break;const take=unit.remaining<left?unit.remaining:left;if(!take)continue;await tx.sharedAllocation.create({data:{partId:part.id,unitId:unit.id,amountCents:take}});unit.remaining-=take;left-=take;}
    if(left)throw new ConflictException('El saldo cambió. Actualiza la cuenta.');
    parts.push({id:part.id,amountCents:amount.toString(),status:part.status,expiresAt});
   }
   return {planId,parts};
  });
 }
 async reserve(id:string,method:string,token:string,key:string,receipt?:IssueDocumentDto){
  const access=await this.upstream.access(token,'CREATE');
  return this.mutate(access,'CLIENT:'+access.grantId,key,'RESERVE',{id,method,...(receipt?{receipt}:{})},async tx=>{
   const part=await tx.sharedPart.findFirst({where:{id,sessionId:access.diningSessionId}});if(!part)throw new NotFoundException();
   receiver(receipt??{kind:'BOLETA'},part.amountCents,this.config);
   if(part.status==='RESERVED'&&part.ownerGrantId===access.grantId&&part.method===method){if(digest(part.receipt??{kind:'BOLETA'})!==digest(receipt??{kind:'BOLETA'}))throw new ConflictException('Los datos del comprobante ya fueron reservados.');return {id,status:'RESERVED'};}
   if(part.status!=='AVAILABLE')throw new ConflictException('Esta parte ya fue reservada, pagada o venció.');
   await tx.sharedPart.update({where:{id},data:{status:'RESERVED',ownerGrantId:access.grantId,method,...(receipt?{receipt:receipt as unknown as Prisma.InputJsonValue}:{})}});return {id,status:'RESERVED'};
  });
 }
 async cancel(id:string,token:string,key:string,reason:string){
  const access=await this.upstream.access(token,'CREATE');
  return this.mutate(access,'CLIENT:'+access.grantId,key,'CANCEL',{id,reason},async tx=>{
   const part=await tx.sharedPart.findFirst({where:{id,sessionId:access.diningSessionId,OR:[{ownerGrantId:access.grantId},{ownerGrantId:null,creatorGrantId:access.grantId}]}});if(!part)throw new NotFoundException();
   if(part.status==='PAID')throw new ConflictException('Un pago confirmado no se anula sin un procedimiento de devolución.');
   if(['AVAILABLE','RESERVED'].includes(part.status))await tx.sharedPart.update({where:{id},data:{status:'CANCELLED'}});return {id,status:part.status==='EXPIRED'?'EXPIRED':'CANCELLED',reason};
  });
 }
 async pay(id:string,token:string|undefined,key:string,staffActor?:string,settlement?:CashierSettlement){
  const part=await this.db.sharedPart.findUnique({where:{id},include:{allocations:{include:{unit:{include:{charge:true}}}}}});if(!part||!part.ownerGrantId)throw new NotFoundException();
  const intent=part.status==='PAID'?'READ':'CREATE';
  const access=staffActor?await this.upstream.accessById(part.ownerGrantId,intent):await this.upstream.access(token!,intent);
  if(access.grantId!==part.ownerGrantId||access.diningSessionId!==part.sessionId)throw new NotFoundException();
  if(!settlement&&(staffActor?part.method!=='CASH':!isNamedDigitalPayment(part.method)))throw new ConflictException('El efectivo requiere confirmación del mozo; el pago digital corresponde al cliente.');
  if(part.status==='PAID')return {id,status:'PAID',replayed:true,isDemo:true};
  // Availability is checked before recording money; accepted historical prices are preserved.
  const chargeIds=[...new Set(part.allocations.map(a=>a.unit.chargeId))];
  const units=await this.db.sharedUnit.findMany({where:{chargeId:{in:chargeIds}}});
  for(const productId of new Set(units.map(u=>u.productId)))await this.upstream.product(productId);
  if(settlement?.method==='CASH'&&(!Number.isSafeInteger(settlement.receivedCents)||BigInt(settlement.receivedCents!)<part.amountCents))throw new BadRequestException('El efectivo recibido no cubre este pago.');
  return this.mutate(access,staffActor?(settlement?'CASHIER:'+staffActor.slice(8):'WAITER:'+staffActor):'CLIENT:'+access.grantId,key,'PAY',{id,...(settlement?{settlement}:{})},async tx=>{
   const current=await tx.sharedPart.findUniqueOrThrow({where:{id}});
   if(current.status==='PAID')return {id,status:'PAID',replayed:true};
   await this.inventory.lock(tx,units);
   if(current.status!=='RESERVED'||current.expiresAt<=new Date())throw new ConflictException('La reserva venció o fue cancelada. No registres ningún cobro.');
   await tx.sharedPart.update({where:{id},data:{status:'PAID',paidAt:new Date(),...(settlement?{method:settlement.method,receivedCents:settlement.method==='CASH'?BigInt(settlement.receivedCents!):null,changeCents:settlement.method==='CASH'?BigInt(settlement.receivedCents!)-current.amountCents:null}:{})}});
   for(const chargeId of chargeIds){
    const charge=await tx.sharedCharge.findUniqueOrThrow({where:{id:chargeId},include:{checkout:true,units:{include:{allocations:{where:{part:{status:'PAID'}}}}}}});
    const paid=charge.units.reduce((sum,u)=>sum+u.allocations.reduce((s,a)=>s+a.amountCents,0n),0n);
    if(paid>charge.totalCents)throw new ConflictException('La cuenta requiere revisión.');
    if(paid!==charge.totalCents||charge.status==='PAID')continue;
    // A former QR owner must still be authorized; sharing cannot resurrect a revoked grant.
    await this.upstream.accessById(charge.ownerGrantId,'CREATE');
    const quote=charge.checkout.snapshot as unknown as Awaited<ReturnType<OrdersService['prepare']>>;
    await this.inventory.consume(tx,quote.items);
    const order=await tx.order.create({data:{id:randomUUID(),clientGrantId:charge.ownerGrantId,diningSessionId:charge.sessionId,tableId:charge.tableId,tableNumber:charge.tableNumber,fulfillment:quote.fulfillment,notes:quote.notes,totalCents:charge.totalCents,idempotencyKey:charge.checkout.idempotencyKey,requestHash:charge.checkout.requestHash,items:{create:quote.items.map(item=>({id:randomUUID(),productId:item.productId,name:item.name,quantity:item.quantity,notes:item.notes,unitPriceCents:BigInt(item.unitPriceCents),subtotalCents:BigInt(item.subtotalCents)}))}},include:orderInclude});
    const eventId=randomUUID();await tx.outboxEvent.create({data:{id:eventId,orderId:order.id,type:'order.created',payload:{eventId,type:'order.created',version:1,occurredAt:order.createdAt.toISOString(),order:serialize(order)} as Prisma.InputJsonValue}});
    await tx.checkout.update({where:{id:chargeId},data:{status:'PAID',paidAt:new Date(),orderId:order.id}});
    await tx.sharedCharge.update({where:{id:chargeId},data:{status:'PAID'}});await recordTrackingChange(tx,order);
    const links=await tx.sharedDocumentPayment.findMany({where:{part:{allocations:{some:{unit:{chargeId}}}}},select:{documentId:true}});
    for(const link of links)await tx.documentOrder.upsert({where:{documentId_orderId:{documentId:link.documentId,orderId:order.id}},create:{documentId:link.documentId,orderId:order.id},update:{}});
   }
   await this.billing.issueSharedPayment(tx,id,(current.receipt as unknown as IssueDocumentDto|null)??{kind:'BOLETA'},access,id);
   return {id,status:'PAID',isDemo:true};
  });
 }
 async cancelCharge(id:string,token:string|undefined,key:string,reason:string,staffActor?:string){
  let access:Pick<Access,'grantId'|'diningSessionId'>;
  if(staffActor){const row=await this.db.sharedCharge.findUnique({where:{id}});if(!row)throw new NotFoundException();await this.billing.visit(row.tableId,row.sessionId);access={grantId:row.ownerGrantId,diningSessionId:row.sessionId};}else access=await this.upstream.access(token!,'CREATE');
  return this.mutate(access,staffActor?'WAITER:'+staffActor:'CLIENT:'+access.grantId,key,'CANCEL_SELECTION',{id,reason},async tx=>{
   const charge=await tx.sharedCharge.findFirst({where:{id,sessionId:access.diningSessionId,ownerGrantId:access.grantId},include:{units:{include:{allocations:{include:{part:true}}}}}});if(!charge)throw new NotFoundException();
   const parts=charge.units.flatMap(u=>u.allocations.map(a=>a.part));
   if(charge.status==='PAID'||parts.some(p=>p.status==='PAID'))throw new ConflictException('Hay pagos confirmados. No se anula ni se inventa una devolución. Solicita revisión.');
   if(!staffActor&&parts.some(p=>p.status==='RESERVED'&&p.ownerGrantId!==access.grantId))throw new ConflictException('Otra persona tiene una reserva vigente. Debe liberarla o esperar su vencimiento.');
   await tx.sharedPart.updateMany({where:{id:{in:parts.map(p=>p.id)},status:{in:['AVAILABLE','RESERVED']}},data:{status:'CANCELLED'}});
   await tx.sharedCharge.update({where:{id},data:{status:'CANCELLED'}});return {id,status:'CANCELLED',reason};
  });
 }
 async client(token:string){const access=await this.upstream.access(token,'READ');let open=true;try{await this.upstream.accessById(access.grantId,'CREATE');}catch(error){if(error instanceof UnauthorizedException)open=false;else throw error;}const result=await this.view(access.diningSessionId,access.grantId);return {...result,tableNumber:access.tableNumber,...(!open?{state:'CLOSED'}:{})};}
 async staff(tableId:string,sessionId:string){const table=await this.billing.visit(tableId,sessionId);return {...await this.view(sessionId),tableNumber:table.number};}
 async view(sessionId:string,grantId?:string){return this.db.$transaction(async tx=>{
  const closed=await this.lock(tx,sessionId,true);
  const orders=await tx.order.findMany({where:{diningSessionId:sessionId},include:{checkout:{include:{sharedCharge:true}}}});
  const charges=await tx.sharedCharge.findMany({where:{sessionId},include:{checkout:{select:{orderId:true,order:{select:{status:true}}}},units:{include:{allocations:{include:{part:true}}}}}});
  const parts=await tx.sharedPart.findMany({where:{sessionId},include:{allocations:{include:{unit:{select:{name:true,ordinal:true}}}},document:{include:{document:{select:{id:true,series:true,number:true,status:true,kind:true}}}}},orderBy:{createdAt:'asc'}});
  let total=0n,paid=0n,unverified=0n;
  for(const order of orders){total+=order.totalCents;if(order.checkout?.status==='PAID'&&!order.checkout.sharedCharge)paid+=order.checkout.totalCents;else if(!order.checkout?.sharedCharge)unverified+=order.totalCents;}
  for(const charge of charges)if(charge.status==='OPEN')total+=charge.totalCents;
  paid+=parts.filter(p=>p.status==='PAID').reduce((s,p)=>s+p.amountCents,0n);
  if(paid>total)throw new ConflictException('Los importes requieren revisión administrativa.');
  const reserved=parts.filter(p=>['AVAILABLE','RESERVED'].includes(p.status)).reduce((s,p)=>s+p.amountCents,0n),balance=total-paid;
  const own=parts.filter(p=>!grantId||p.ownerGrantId===grantId||p.status==='AVAILABLE');
  return {id:sessionId,tableNumber:charges[0]?.tableNumber??orders[0]?.tableNumber??null,state:closed?'CLOSED':balance===0n?(total?'PAID':'OPEN'):paid?'PARTIALLY_PAID':'OPEN',totalCents:total.toString(),paidCents:paid.toString(),balanceCents:balance.toString(),reservedCents:reserved.toString(),unverifiedCents:unverified.toString(),freeCents:(balance-reserved-unverified).toString(),paymentCount:parts.filter(p=>p.status==='PAID').length+orders.filter(o=>o.checkout?.status==='PAID'&&!o.checkout.sharedCharge).length,
   orders:orders.filter(o=>!grantId||o.clientGrantId===grantId).map(o=>({id:o.id,status:o.status,totalCents:o.totalCents.toString(),createdAt:o.createdAt})),
   charges:charges.map(c=>({id:c.id,status:c.status,owned:!grantId||c.ownerGrantId===grantId,mayReview:!!grantId&&c.status==='PAID'&&c.checkout.order?.status==='DELIVERED'&&c.units.some(u=>u.allocations.some(a=>a.part.ownerGrantId===grantId&&a.part.status==='PAID')),totalCents:c.totalCents.toString(),orderId:c.checkout.orderId,units:c.units.map(u=>({id:u.id,name:u.name,ordinal:u.ordinal,priceCents:u.priceCents.toString(),freeCents:(u.priceCents-u.allocations.filter(a=>active.includes(a.part.status)).reduce((s,a)=>s+a.amountCents,0n)).toString()}))})),
   parts:own.map(p=>({id:p.id,planId:p.planId,status:p.status,owned:!grantId||p.ownerGrantId===grantId,canCancel:p.ownerGrantId===grantId||p.ownerGrantId===null&&p.creatorGrantId===grantId,amountCents:p.amountCents.toString(),method:p.ownerGrantId===grantId||!grantId?p.method:null,expiresAt:p.expiresAt,paidAt:p.paidAt,concepts:p.allocations.map(a=>({name:a.unit.name,unit:a.unit.ordinal,amountCents:a.amountCents.toString()})),document:p.document&&(!grantId||p.ownerGrantId===grantId)?{id:p.document.document.id,kind:p.document.document.kind,status:p.document.document.status,label:p.document.document.series+'-'+p.document.document.number.toString().padStart(8,'0'),totalCents:p.amountCents.toString(),paidCents:p.amountCents.toString(),balanceCents:'0',tableNumber:charges[0]?.tableNumber,issuedAt:p.paidAt}:null})),
   operations:await tx.sharedOperation.findMany({where:{sessionId,...(grantId?{actor:'CLIENT:'+grantId}:{})},select:{id:true,action:true,createdAt:true,result:true},orderBy:{createdAt:'desc'},take:100}),
   inconsistencies:orders.filter(o=>o.status==='CANCELLED').map(o=>({orderId:o.id,reason:'Pedido cancelado: revisar sus pagos. No se registró una devolución automática.'})),
   endPayment:{enabled:false,blocked:true,reason:'Se requiere admisión individual autorizada por el personal, límites de consumo y revocación. El QR estático no autoriza deuda.'}};
 },{timeout:15000});}
 async adminList(){const rows=await this.db.$queryRaw<{sessionId:string}[]>`SELECT "sessionId" FROM "SessionCheckoutGate" UNION SELECT "diningSessionId" AS "sessionId" FROM "Order" ORDER BY "sessionId" LIMIT 200`;const tables=await this.billing.openVisits(),open=new Map(tables.filter(t=>t.active&&t.session).map(t=>[t.session!.id,t.number]));return {data:await Promise.all(rows.map(async row=>{const result=await this.view(row.sessionId);return {...result,tableNumber:result.tableNumber??open.get(row.sessionId)??null,...(!open.has(row.sessionId)?{state:'CLOSED'}:{})};})),limit:200};}
}
