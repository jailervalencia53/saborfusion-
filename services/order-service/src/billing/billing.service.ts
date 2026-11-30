import { ConflictException,ForbiddenException,Injectable,NotFoundException,ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma.service';
import { UpstreamService } from '../upstream.service';
import { digest } from '../policy';
import { Prisma,type DemoDocument } from '../generated/prisma/client';
import { type Actor,type BillingSnapshot,DocumentQuery,IssueDocumentDto,receiver } from './contracts';

export function documentSummary(row:DemoDocument&{orders?:{orderId:string}[]}){
 return {id:row.id,kind:row.kind,label:`${row.series}-${row.number.toString().padStart(8,'0')}`,series:row.series,number:row.number.toString(),status:row.status,tableNumber:row.tableNumber,issuedAt:row.issuedAt,totalCents:row.totalCents.toString(),paidCents:row.paidCents.toString(),balanceCents:row.balanceCents.toString(),isDemo:true,...(row.orders?{orderIds:row.orders.map(link=>link.orderId)}:{})};
}
@Injectable()
export class BillingService {
 constructor(private readonly db:PrismaService,private readonly access:UpstreamService,private readonly config:ConfigService){}
 options(){return {isDemo:true,dniRequired:this.config.get('BILLING_BOLETA_REQUIRE_DNI',false),dniThresholdCents:String(this.config.get('BILLING_BOLETA_DNI_THRESHOLD_CENTS',0)),facturaAddressRequired:this.config.get('BILLING_FACTURA_REQUIRE_ADDRESS',false),identityValidation:'FORMAT_ONLY',fiscalIntegration:'NOT_IMPLEMENTED'};}
 private async number(tx:Prisma.TransactionClient,series:string){
  const [row]=await tx.$queryRaw<{value:bigint}[]>`INSERT INTO "DocumentSequence" (series,value) VALUES (${series},1) ON CONFLICT (series) DO UPDATE SET value="DocumentSequence".value+1 RETURNING value`;
  return row!.value;
 }
 private base(at:Date):BillingSnapshot{return {version:1,isDemo:true,restaurant:{name:'Saborfusión Restaurant',legalIdentity:null},currency:'PEN',timeZone:'America/Lima',issuedAt:at.toISOString(),receiver:null,orders:[],lines:[],payments:[],totalCents:'0',paidCents:'0',balanceCents:'0',legacyUnverifiedCents:'0',notes:['Los importes son los registrados; no se calcula un desglose de IGV.']};}
 private replay(row:DemoDocument,hash:string){if(row.requestHash!==hash)throw new ConflictException('Esta clave ya corresponde a otro documento o destinatario.');return row;}
 private async create(tx:Prisma.TransactionClient,data:{kind:'BOLETA'|'FACTURA'|'PREBILL';ownerGrantId:string|null;tableId:string;tableNumber:number;diningSessionId:string;snapshot:BillingSnapshot;scope:string;key:string;hash:string;actor:Actor;orderIds:string[];payment?:{id:string;amount:bigint};sharedPayment?:{id:string;amount:bigint}}){
  const series={BOLETA:'DEMO-BOLETA',FACTURA:'DEMO-FACTURA',PREBILL:'DEMO-PRECUENTA'}[data.kind];
  const row=await tx.demoDocument.create({data:{id:randomUUID(),kind:data.kind,series,number:await this.number(tx,series),ownerGrantId:data.ownerGrantId,tableId:data.tableId,tableNumber:data.tableNumber,diningSessionId:data.diningSessionId,totalCents:BigInt(data.snapshot.totalCents),paidCents:BigInt(data.snapshot.paidCents),balanceCents:BigInt(data.snapshot.balanceCents),snapshot:data.snapshot as unknown as Prisma.InputJsonValue,issuedAt:new Date(data.snapshot.issuedAt),actorScope:data.scope,idempotencyKey:data.key,requestHash:data.hash,
   orders:{create:data.orderIds.map(orderId=>({orderId}))},...(data.payment?{payments:{create:{id:randomUUID(),checkoutId:data.payment.id,amountCents:data.payment.amount}}}:{}),...(data.sharedPayment?{sharedPayments:{create:{id:randomUUID(),partId:data.sharedPayment.id,amountCents:data.sharedPayment.amount}}}:{}),audit:{create:{id:randomUUID(),action:'ISSUED',actorRole:data.actor.role,actorId:data.actor.id}}}});
  return row;
 }
 async clientList(orderId:string,token:string){
  const auth=await this.access.access(token,'READ');
  const order=await this.db.order.findFirst({where:{id:orderId,clientGrantId:auth.grantId}});if(!order)throw new NotFoundException('Pedido no encontrado');
  const rows=await this.db.demoDocument.findMany({where:{ownerGrantId:auth.grantId,orders:{some:{orderId}},kind:{not:'PREBILL'}},include:{orders:{select:{orderId:true}}},orderBy:{issuedAt:'desc'}});
  const options=this.options(),threshold=BigInt(options.dniThresholdCents);
  return {data:rows.map(documentSummary),options:{...options,dniRequired:options.dniRequired||threshold>0n&&order.totalCents>=threshold},expiresAt:auth.expiresAt};
 }
 async issue(orderId:string,body:IssueDocumentDto,token:string,key:string){
  const auth=await this.access.access(token,'READ');
  return this.db.$transaction(tx=>this.issuePayment(tx,orderId,body,auth.grantId,key),{timeout:15000}).catch(error=>{if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')throw new ConflictException('El pago ya tiene un comprobante. Consulta el historial.');throw error;});
 }
 async issuePayment(tx:Prisma.TransactionClient,orderId:string,body:IssueDocumentDto,grantId:string,key:string){
   const order=await tx.order.findFirst({where:{id:orderId,clientGrantId:grantId},include:{items:true,checkout:true}});
   if(!order)throw new NotFoundException('Pedido no encontrado');
   const payment=order.checkout;
   if(payment&&await tx.sharedCharge.findUnique({where:{id:payment.id}}))throw new ConflictException('Este pedido se financió con aportaciones. Emite únicamente el comprobante de tu pago desde Mi cuenta.');
   if(!payment||payment.status!=='PAID'||!payment.paidAt||!payment.isDemo||payment.totalCents!==order.totalCents||payment.clientGrantId!==grantId||payment.diningSessionId!==order.diningSessionId||payment.tableId!==order.tableId)throw new ConflictException('Se requiere un pago de demostración confirmado y conciliado. Los pedidos anteriores sin registro de pago necesitan revisión.');
   const recipient=receiver(body,payment.totalCents,this.config),hash=digest({orderId,kind:body.kind,receiver:recipient}),scope='CLIENT:'+grantId;
   const replay=await tx.demoDocument.findUnique({where:{actorScope_idempotencyKey:{actorScope:scope,idempotencyKey:key}}});
   if(replay)return documentSummary(this.replay(replay,hash));
   await tx.$queryRaw`SELECT id FROM "Checkout" WHERE id=${payment.id}::uuid FOR UPDATE`;
   const prior=await tx.documentPayment.findUnique({where:{checkoutId:payment.id},include:{document:true}});
   if(prior){if(prior.document.status==='VOID')throw new ConflictException('El documento anterior fue anulado. Su reemplazo requiere revisión administrativa; no se reutiliza este pago automáticamente.');return documentSummary(this.replay(prior.document,hash));}
   if(order.status==='CANCELLED')throw new ConflictException('El pedido fue cancelado. El personal debe revisar el pago antes de emitir.');
   const at=new Date(),snapshot=this.base(at);snapshot.receiver=recipient;snapshot.totalCents=order.totalCents.toString();snapshot.paidCents=snapshot.totalCents;
   snapshot.orders=[{id:order.id,status:order.status,createdAt:order.createdAt.toISOString()}];
   snapshot.lines=order.items.map(item=>({orderId:order.id,source:'ORDER',name:item.name,quantity:item.quantity,notes:item.notes,unitPriceCents:item.unitPriceCents.toString(),subtotalCents:item.subtotalCents.toString()}));
   if(snapshot.lines.reduce((sum,line)=>sum+BigInt(line.subtotalCents),0n)!==order.totalCents||snapshot.lines.some(line=>BigInt(line.subtotalCents)!==BigInt(line.unitPriceCents)*BigInt(line.quantity)))throw new ConflictException('Los importes históricos del pedido requieren revisión.');
   snapshot.payments=[{checkoutId:payment.id,method:payment.settledMethod??payment.method,amountCents:payment.totalCents.toString(),paidAt:payment.paidAt.toISOString(),isDemo:true}];
   const row=await this.create(tx,{kind:body.kind,ownerGrantId:grantId,tableId:order.tableId,tableNumber:order.tableNumber,diningSessionId:order.diningSessionId,snapshot,scope,key,hash,actor:{role:'CLIENT',id:grantId},orderIds:[order.id],payment:{id:payment.id,amount:payment.totalCents}});
   return documentSummary(row);
 }
 async openVisits(){
  let response:Response;try{response=await fetch(new URL('/internal/staff/tables',this.config.getOrThrow<string>('TABLE_SERVICE_URL')),{headers:{Authorization:'Bearer '+this.config.getOrThrow<string>('TABLE_STAFF_SERVICE_KEY')},redirect:'error',signal:AbortSignal.timeout(5000)});}catch{throw new ServiceUnavailableException('No se pudo comprobar la visita.');}
  if(!response.ok)throw new ServiceUnavailableException('No se pudo comprobar la visita.');
  const payload=await response.json() as {data:{id:string;number:number;active:boolean;session:{id:string}|null}[]};
  if(!Array.isArray(payload.data))throw new ServiceUnavailableException('No se pudo comprobar la visita.');return payload.data;
 }
 async visit(tableId:string,sessionId:string){
  const table=(await this.openVisits()).find(row=>row.id===tableId&&row.active&&row.session?.id===sessionId);
  if(!table)throw new NotFoundException('La visita no está abierta en esta mesa.');return table;
 }
 async sharedList(id:string,token:string){
  const auth=await this.access.access(token,'READ');const part=await this.db.sharedPart.findFirst({where:{id,ownerGrantId:auth.grantId,sessionId:auth.diningSessionId},include:{document:{include:{document:true}}}});if(!part)throw new NotFoundException();
  const options=this.options(),threshold=BigInt(options.dniThresholdCents);
  return {data:part.document?[documentSummary(part.document.document)]:[],options:{...options,dniRequired:options.dniRequired||threshold>0n&&part.amountCents>=threshold},expiresAt:auth.expiresAt};
 }
 async issueShared(id:string,body:IssueDocumentDto,token:string,key:string){
  const auth=await this.access.access(token,'READ');
  return this.db.$transaction(tx=>this.issueSharedPayment(tx,id,body,auth,key),{timeout:15000});
 }
 async issueSharedPayment(tx:Prisma.TransactionClient,id:string,body:IssueDocumentDto,auth:{grantId:string;diningSessionId:string;tableId:string;tableNumber:number},key:string){
   await tx.$queryRaw`SELECT id FROM "SharedPart" WHERE id=${id}::uuid FOR UPDATE`;
   const part=await tx.sharedPart.findFirst({where:{id,ownerGrantId:auth.grantId,sessionId:auth.diningSessionId},include:{allocations:{include:{unit:{include:{charge:{include:{checkout:true}}}}}},document:{include:{document:true}}}});
   if(!part)throw new NotFoundException();if(part.status!=='PAID'||!part.paidAt)throw new ConflictException('Se requiere una aportación confirmada.');
   const recipient=receiver(body,part.amountCents,this.config),hash=digest({partId:id,kind:body.kind,receiver:recipient}),scope='CLIENT:'+auth.grantId;
   const prior=await tx.demoDocument.findUnique({where:{actorScope_idempotencyKey:{actorScope:scope,idempotencyKey:key}}});if(prior)return documentSummary(this.replay(prior,hash));
   if(part.document){if(part.document.document.status==='VOID')throw new ConflictException('Documento anulado; su pago sigue reservado. Solicita revisión administrativa.');return documentSummary(this.replay(part.document.document,hash));}
   if(part.allocations.reduce((s,a)=>s+a.amountCents,0n)!==part.amountCents)throw new ConflictException('La aportación requiere revisión.');
   const snapshot=this.base(new Date());snapshot.receiver=recipient;snapshot.totalCents=part.amountCents.toString();snapshot.paidCents=snapshot.totalCents;
   snapshot.lines=part.allocations.map(a=>({orderId:a.unit.charge.checkout.orderId,source:'SHARED_ALLOCATION',name:`Aporte a ${a.unit.name} · unidad ${a.unit.ordinal} (${a.amountCents}/${a.unit.priceCents} céntimos)`,quantity:1,notes:'Fracción monetaria asignada; no representa otra unidad consumida.',unitPriceCents:a.amountCents.toString(),subtotalCents:a.amountCents.toString()}));
   snapshot.payments=[{checkoutId:id,method:part.method!,amountCents:part.amountCents.toString(),paidAt:part.paidAt.toISOString(),isDemo:true}];
   snapshot.notes.push('Comprobante exclusivo de esta aportación confirmada. No cubre pagos de otros clientes ni el resto de la selección. La preparación comienza al completar su financiación.');
   const orderIds=[...new Set(part.allocations.flatMap(a=>a.unit.charge.checkout.orderId?[a.unit.charge.checkout.orderId]:[]))];
   return documentSummary(await this.create(tx,{kind:body.kind,ownerGrantId:auth.grantId,tableId:auth.tableId,tableNumber:auth.tableNumber,diningSessionId:auth.diningSessionId,snapshot,scope,key,hash,actor:{role:'CLIENT',id:auth.grantId},orderIds,sharedPayment:{id,amount:part.amountCents}}));
 }
 async prebill(tableId:string,sessionId:string,actor:Actor,key:string){
  if(actor.role!=='WAITER')throw new ForbiddenException();
  const table=await this.visit(tableId,sessionId),scope=actor.role+':'+actor.id,hash=digest({tableId,sessionId,kind:'PREBILL'});
  return this.db.$transaction(async tx=>{
   // Bloqueo compartido con checkout: obtiene una instantánea coherente al emitir la precuenta.
   await tx.$executeRaw`INSERT INTO "SessionCheckoutGate" ("sessionId") VALUES (${sessionId}::uuid) ON CONFLICT DO NOTHING`;
   await tx.$queryRaw`SELECT "sessionId" FROM "SessionCheckoutGate" WHERE "sessionId"=${sessionId}::uuid FOR UPDATE`;
   const prior=await tx.demoDocument.findUnique({where:{actorScope_idempotencyKey:{actorScope:scope,idempotencyKey:key}}});if(prior)return documentSummary(this.replay(prior,hash));
   const orders=await tx.order.findMany({where:{tableId,diningSessionId:sessionId},include:{items:true,checkout:true},orderBy:{createdAt:'asc'}});
   const pending=await tx.checkout.findMany({where:{tableId,diningSessionId:sessionId,status:'PENDING',expiresAt:{gt:new Date()}},orderBy:{createdAt:'asc'}});
   const shared=await tx.sharedCharge.findMany({where:{tableId,sessionId,status:'OPEN'},include:{units:true}});
   const sharedPaid=await tx.sharedPart.findMany({where:{sessionId,status:'PAID'},include:{allocations:{include:{unit:{include:{charge:true}}}}}});
   const snapshot=this.base(new Date());let total=0n,paid=0n,unverified=0n;
   for(const order of orders){
    total+=order.totalCents;snapshot.orders.push({id:order.id,status:order.status,createdAt:order.createdAt.toISOString()});
    snapshot.lines.push(...order.items.map(item=>({orderId:order.id,source:'ORDER' as const,name:item.name,quantity:item.quantity,notes:item.notes,unitPriceCents:item.unitPriceCents.toString(),subtotalCents:item.subtotalCents.toString()})));
    const payment=order.checkout;
    if(payment?.status==='PAID'&&!payment.isDemo)throw new ConflictException('Esta fase solo procesa pagos de demostración.');
    if(payment?.status==='PAID'&&payment.paidAt&&payment.totalCents===order.totalCents){if(!await tx.sharedCharge.findUnique({where:{id:payment.id}})){paid+=payment.totalCents;snapshot.payments.push({checkoutId:payment.id,method:payment.settledMethod??payment.method,amountCents:payment.totalCents.toString(),paidAt:payment.paidAt.toISOString(),isDemo:true});}}else unverified+=order.totalCents;
    if(order.status==='CANCELLED')snapshot.notes.push(`Pedido ${order.id.slice(0,8)} cancelado: revisar con el personal. No se registra una devolución automática.`);
   }
   for(const charge of shared){total+=charge.totalCents;snapshot.lines.push(...charge.units.map(u=>({orderId:null,source:'PENDING_SELECTION' as const,name:u.name,quantity:1,notes:'Selección compartida; cocina espera su financiación completa.',unitPriceCents:u.priceCents.toString(),subtotalCents:u.priceCents.toString()})));}
   for(const part of sharedPaid){paid+=part.amountCents;snapshot.payments.push({checkoutId:part.id,method:part.method!,amountCents:part.amountCents.toString(),paidAt:part.paidAt!.toISOString(),isDemo:true});}
   for(const checkout of pending){
    const quote=checkout.snapshot as unknown as {items:{name:string;quantity:number;notes:string;unitPriceCents:number;subtotalCents:number}[]};
    if(!Array.isArray(quote.items)||!quote.items.length||quote.items.some(item=>!Number.isSafeInteger(item.quantity)||item.quantity<1||!Number.isSafeInteger(item.unitPriceCents)||item.unitPriceCents<=0||!Number.isSafeInteger(item.subtotalCents)||item.subtotalCents!==item.quantity*item.unitPriceCents)||quote.items.reduce((sum,item)=>sum+BigInt(item.subtotalCents),0n)!==checkout.totalCents)throw new ConflictException('Una selección pendiente necesita revisión antes de generar su precuenta.');
    total+=checkout.totalCents;snapshot.lines.push(...quote.items.map(item=>({orderId:null,source:'PENDING_SELECTION' as const,name:item.name,quantity:item.quantity,notes:item.notes,unitPriceCents:String(item.unitPriceCents),subtotalCents:String(item.subtotalCents)})));
   }
   if(pending.length)snapshot.notes.push('Las selecciones pendientes aún no son pedidos y deben pagarse antes de enviarse a cocina. Pueden vencer o cambiar; esta precuenta no garantiza sus precios.');
   if(unverified)snapshot.notes.push('Hay pedidos anteriores cuyo pago no está registrado en esta fase. El saldo incluye importes por confirmar, no una deuda tributaria acreditada.');
   snapshot.totalCents=total.toString();snapshot.paidCents=paid.toString();snapshot.balanceCents=(total-paid).toString();snapshot.legacyUnverifiedCents=unverified.toString();
   return documentSummary(await this.create(tx,{kind:'PREBILL',ownerGrantId:null,tableId,tableNumber:table.number,diningSessionId:sessionId,snapshot,scope,key,hash,actor,orderIds:orders.map(order=>order.id)}));
  },{timeout:15000});
 }
 async clientGet(id:string,token:string){const auth=await this.access.access(token,'READ');const row=await this.db.demoDocument.findFirst({where:{id,ownerGrantId:auth.grantId,kind:{not:'PREBILL'}}});if(!row)throw new NotFoundException('Documento no encontrado');return row;}
 async adminGet(id:string){const row=await this.db.demoDocument.findUnique({where:{id}});if(!row)throw new NotFoundException('Documento no encontrado');return row;}
 async adminList(query:DocumentQuery){
  const from=query.from?new Date(query.from+'T00:00:00-05:00'):undefined,to=query.to?new Date(new Date(query.to+'T00:00:00-05:00').getTime()+86400000):undefined;
  if(from&&to&&from>=to)throw new ConflictException('El intervalo de fechas no es válido.');
  const search=query.q?.trim();const digits=search?.match(/(?:^|[- ])(\d{1,18})$/)?.[1];
  const where:Prisma.DemoDocumentWhereInput={...(query.status?{status:query.status}:{}),...(search?{OR:[{series:{contains:search,mode:'insensitive'}},...(digits?[{number:BigInt(digits)}]:[])]}:{}),...(query.kind?{kind:query.kind}:{}),...(query.orderId?{orders:{some:{orderId:query.orderId}}}:{}),...(from||to?{issuedAt:{...(from?{gte:from}:{}),...(to?{lt:to}:{})}}:{})};
  const [rows,total]=await this.db.$transaction([this.db.demoDocument.findMany({where,include:{orders:{select:{orderId:true}}},orderBy:[{issuedAt:'desc'},{id:'desc'}],skip:(query.page-1)*query.limit,take:query.limit}),this.db.demoDocument.count({where})],{isolationLevel:'RepeatableRead'});
  return {data:rows.map(documentSummary),meta:{page:query.page,total,totalPages:Math.ceil(total/query.limit)}};
 }
 async staffList(tableId:string,sessionId:string){await this.visit(tableId,sessionId);const rows=await this.db.demoDocument.findMany({where:{tableId,diningSessionId:sessionId},orderBy:{issuedAt:'desc'},take:100});return {data:rows.map(documentSummary)};}
 async staffGet(id:string){const row=await this.adminGet(id);if(row.kind!=='PREBILL')throw new ForbiddenException('El mozo consulta metadatos de comprobantes, sin datos personales ni su PDF.');await this.visit(row.tableId,row.diningSessionId);return row;}
 async staffPrint(id:string,actor:Actor){
  const row=await this.adminGet(id);await this.visit(row.tableId,row.diningSessionId);
  if(row.status==='VOID')throw new ConflictException('El comprobante está anulado. Consulta a administración.');
  await this.db.documentAudit.create({data:{id:randomUUID(),documentId:id,action:'PRINTED',actorRole:actor.role,actorId:actor.id,reason:'Solicitud de impresión por el personal durante la visita vigente.'}});
  return row;
 }
 async void(id:string,reason:string,actor:Actor){
  if(actor.role!=='ADMIN')throw new ForbiddenException();
  return this.db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM "DemoDocument" WHERE id=${id}::uuid FOR UPDATE`;const row=await tx.demoDocument.findUnique({where:{id}});if(!row)throw new NotFoundException();if(row.status==='VOID')return documentSummary(row);const result=await tx.demoDocument.update({where:{id},data:{status:'VOID'}});await tx.documentAudit.create({data:{id:randomUUID(),documentId:id,action:'VOIDED',actorRole:actor.role,actorId:actor.id,reason}});return documentSummary(result);});
 }
 async detail(row:DemoDocument,admin=false){return {...documentSummary(row),snapshot:row.snapshot,...(admin?{audit:await this.db.documentAudit.findMany({where:{documentId:row.id},orderBy:{createdAt:'asc'},select:{action:true,actorRole:true,actorId:true,reason:true,createdAt:true}})}:{})};}
}
