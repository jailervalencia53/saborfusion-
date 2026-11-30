import 'reflect-metadata';
import assert from 'node:assert/strict';
import { before,after,it } from 'node:test';
import { createServer,type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { type INestApplication,ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaService } from '../src/prisma.service';
import { BillingPdf } from '../src/billing/pdf.service';
import { receiver } from '../src/billing/contracts';
import { AdminSalesSummary } from '../src/billing/admin-summary';
let app:INestApplication,db:PrismaService,server:Server,source:Server,first='',second='',legacy='',pending='';
const grant=randomUUID(),otherGrant=randomUUID(),table=randomUUID(),visit=randomUUID(),product=randomUUID(),token='a'.repeat(64),otherToken='b'.repeat(64),adminKey='D'.repeat(48),staffKey='W'.repeat(48),tableRead='R'.repeat(48);
let revoked=false,open=true,receiptId='';const owned:string[]=[];
const auth=(req:request.Test)=>req.auth(token,{type:'bearer'});
const internal=(req:request.Test,key=adminKey)=>req.auth(key,{type:'bearer'}).set('X-Billing-Actor','test-actor');
const issue=(id=first,body:object={kind:'BOLETA'},key=randomUUID())=>auth(request(server).post(`/orders/${id}/documents`)).set('Idempotency-Key',key).send(body);
before(async()=>{
 if(!process.env.ORDER_DATABASE_URL||!new URL(process.env.ORDER_DATABASE_URL).pathname.endsWith('_test'))throw Error('Se exige una base _test.');
 source=createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json');
  if(req.url==='/internal/staff/tables'){if(req.headers.authorization!=='Bearer '+tableRead){res.statusCode=401;res.end('{}');return;}res.end(JSON.stringify({data:[{id:table,number:10,active:true,session:open?{id:visit}:null}]}));return;}
  let raw='';for await(const chunk of req)raw+=chunk;const value=JSON.parse(raw) as {token:string};
  if(revoked||![token,otherToken].includes(value.token)){res.statusCode=401;res.end('{}');return;}
  res.end(JSON.stringify({grantId:value.token===token?grant:otherGrant,diningSessionId:visit,tableId:table,tableNumber:10,fulfillment:'DINE_IN',expiresAt:new Date(Date.now()+600000).toISOString()}));
 });await new Promise<void>(resolve=>source.listen(0,'127.0.0.1',resolve));const address=source.address();assert.ok(address&&typeof address==='object');
 Object.assign(process.env,{NODE_ENV:'test',TABLE_SERVICE_URL:'http://127.0.0.1:'+address.port,TABLE_ORDER_SERVICE_KEY:'T'.repeat(48),TABLE_STAFF_SERVICE_KEY:tableRead,BILLING_ADMIN_SERVICE_KEY:adminKey,BILLING_STAFF_SERVICE_KEY:staffKey,ORDER_OUTBOX_ENABLED:'false',RABBITMQ_USER:'test',RABBITMQ_PASSWORD:'test'});
 const {AppModule}=await import('../src/app.module.js');const module=await Test.createTestingModule({imports:[AppModule]}).compile();app=module.createNestApplication();app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();db=app.get(PrismaService);server=app.getHttpServer() as Server;
 for(let index=0;index<3;index++){
  const order=await db.order.create({data:{id:randomUUID(),clientGrantId:grant,diningSessionId:visit,tableId:table,tableNumber:10,fulfillment:'DINE_IN',totalCents:3030n,idempotencyKey:randomUUID(),requestHash:'f'.repeat(64),items:{create:{id:randomUUID(),productId:product,name:'Plato histórico de prueba',notes:'Sin sal',quantity:3,unitPriceCents:1010n,subtotalCents:3030n}}}});owned.push(order.id);if(index===0)first=order.id;if(index===1)second=order.id;if(index===2){legacy=order.id;continue;}
  await db.checkout.create({data:{id:randomUUID(),clientGrantId:grant,diningSessionId:visit,tableId:table,tableNumber:10,method:index===0?'DEMO_DIGITAL':'CASH',status:'PAID',paidAt:new Date(),isDemo:true,totalCents:3030n,request:{},snapshot:{},requestHash:'f'.repeat(64),idempotencyKey:randomUUID(),expiresAt:new Date(Date.now()+600000),orderId:order.id}});
 }
 const selection=await db.checkout.create({data:{id:randomUUID(),clientGrantId:otherGrant,diningSessionId:visit,tableId:table,tableNumber:10,method:'CASH',status:'PENDING',isDemo:true,totalCents:1010n,request:{},snapshot:{items:[{name:'Selección pendiente',quantity:1,notes:'Poco picante',unitPriceCents:1010,subtotalCents:1010}]},requestHash:'e'.repeat(64),idempotencyKey:randomUUID(),expiresAt:new Date(Date.now()+600000)}});pending=selection.id;
});
after(async()=>{try{if(db){const docs=await db.demoDocument.findMany({where:{OR:[{ownerGrantId:grant},{diningSessionId:visit}]},select:{id:true}});const ids=docs.map(row=>row.id);await db.documentAudit.deleteMany({where:{documentId:{in:ids}}});await db.documentPayment.deleteMany({where:{documentId:{in:ids}}});await db.documentOrder.deleteMany({where:{documentId:{in:ids}}});await db.demoDocument.deleteMany({where:{id:{in:ids}}});await db.checkout.deleteMany({where:{diningSessionId:visit}});await db.sessionCheckoutGate.deleteMany({where:{sessionId:visit}});await db.orderItem.deleteMany({where:{orderId:{in:owned}}});await db.order.deleteMany({where:{id:{in:owned}}});}}finally{await app?.close();source?.closeAllConnections();await new Promise<void>(resolve=>source?.close(()=>resolve()));}});
it('reglas configurables: DNI opcional/obligatorio y factura sin afirmar validación SUNAT',()=>{
 const optional=new ConfigService({BILLING_BOLETA_REQUIRE_DNI:false,BILLING_BOLETA_DNI_THRESHOLD_CENTS:0,BILLING_FACTURA_REQUIRE_ADDRESS:false});assert.equal(receiver({kind:'BOLETA'},100n,optional).dni,null);
 assert.throws(()=>receiver({kind:'BOLETA'},3030n,new ConfigService({BILLING_BOLETA_DNI_THRESHOLD_CENTS:3000})),/DNI/);
 assert.throws(()=>receiver({kind:'FACTURA',ruc:'123',businessName:'Prueba'},100n,optional),/11/);
 assert.throws(()=>receiver({kind:'FACTURA',ruc:'20999999999',businessName:'Prueba'},100n,new ConfigService({BILLING_FACTURA_REQUIRE_ADDRESS:true})),/dirección/);
 assert.equal(receiver({kind:'FACTURA',ruc:'20999999999',businessName:'Prueba'},100n,optional).validation,'FORMAT_ONLY');
});
it('emite una sola boleta con numeración transaccional ante reintentos concurrentes',async()=>{
 const key=randomUUID();const responses=await Promise.all([issue(first,{kind:'BOLETA',name:'Cliente de prueba',dni:'12345678'},key),issue(first,{kind:'BOLETA',name:'Cliente de prueba',dni:'12345678'},key),issue(first,{kind:'BOLETA',name:'Cliente de prueba',dni:'12345678'},key)]);
 for(const response of responses)assert.equal(response.status,201);receiptId=responses[0]!.body.id as string;assert.ok(responses.every(response=>response.body.id===receiptId));
 assert.equal(await db.documentPayment.count({where:{documentId:receiptId}}),1);assert.equal(await db.documentAudit.count({where:{documentId:receiptId,action:'ISSUED'}}),1);
 const detail=await auth(request(server).get('/documents/'+receiptId)).expect(200);assert.equal(detail.body.snapshot.lines[0].unitPriceCents,'1010');assert.equal(detail.body.totalCents,'3030');assert.match(detail.body.label,/^DEMO-BOLETA-/);
});
it('dos clientes en la misma mesa no comparten documentos; revocar el acceso bloquea PDF',async()=>{
 await request(server).get('/documents/'+receiptId).auth(otherToken,{type:'bearer'}).expect(404);await request(server).get(`/orders/${first}/documents`).auth(otherToken,{type:'bearer'}).expect(404);
 await request(server).get('/documents/'+receiptId+'/pdf').expect(401);revoked=true;await auth(request(server).get('/documents/'+receiptId+'/pdf')).expect(401);revoked=false;
 const listing=await auth(request(server).get(`/orders/${first}/documents`)).expect(200);assert.equal(listing.body.data.length,1);assert.ok(!JSON.stringify(listing.body.data).includes('12345678'));assert.ok(!JSON.stringify(listing.body).includes('requestHash'));
});
it('rechaza documentos incompatibles, precios del navegador, DNI/RUC inválidos y pagos no acreditados',async()=>{
 await issue(first,{kind:'FACTURA',ruc:'20999999999',businessName:'Prueba'}).expect(409);await issue(first,{kind:'BOLETA',name:'Otro receptor'}).expect(409);
 await issue(second,{kind:'BOLETA',dni:'123'}).expect(400);await issue(second,{kind:'FACTURA',ruc:'12345678',businessName:'Prueba'}).expect(400);await issue(second,{kind:'BOLETA',totalCents:1}).expect(400);
 await issue(legacy,{kind:'BOLETA'}).expect(409);await issue(second,{kind:'FACTURA'}).expect(400);
 const key=randomUUID();await issue(second,{kind:'FACTURA',ruc:'20999999999',businessName:'Razón social de prueba',address:'Dirección de prueba'},key).expect(201);await issue(first,{kind:'BOLETA'},key).expect(409);
});
it('reconstruye PDFs A4 y térmico de 80 mm desde el registro, sin datos legales del restaurante inventados',async()=>{
 for(const format of ['A4','80MM']){
  const response=await auth(request(server).get('/documents/'+receiptId+'/pdf?format='+format)).buffer(true).parse((res,done)=>{const chunks:Buffer[]=[];res.on('data',(chunk:Buffer)=>chunks.push(chunk));res.on('end',()=>done(null,Buffer.concat(chunks)));}).expect(200).expect('Content-Type',/application\/pdf/).expect('Cache-Control','no-store');
  const pdf=response.body as Buffer;assert.equal(pdf.subarray(0,5).toString(),'%PDF-');assert.match(pdf.toString('latin1'),format==='A4'?/\/MediaBox\s*\[0 0 595\.28/:/\/MediaBox\s*\[0 0 226\.77/);
 }
 const row=await db.demoDocument.findUniqueOrThrow({where:{id:receiptId}});const snapshot=row.snapshot as {restaurant:{legalIdentity:unknown}};assert.equal(snapshot.restaurant.legalIdentity,null);
 const unchanged=await app.get(BillingPdf).render(row,'A4');assert.ok(unchanged.length>1000);
});
it('precuenta incluye pagos confirmados, pendientes y legado sin duplicar ni crear pedidos',async()=>{
 const count=await db.order.count({where:{diningSessionId:visit}});const path=`/internal/billing/staff/tables/${table}/visits/${visit}/prebill`,key=randomUUID();
 const first=await internal(request(server).post(path),staffKey).set('Idempotency-Key',key).send({}).expect(201);const replay=await internal(request(server).post(path),staffKey).set('Idempotency-Key',key).send({}).expect(201);assert.equal(first.body.id,replay.body.id);
 assert.equal(first.body.totalCents,'10100');assert.equal(first.body.paidCents,'6060');assert.equal(first.body.balanceCents,'4040');assert.equal(await db.order.count({where:{diningSessionId:visit}}),count);
 const detail=await internal(request(server).get('/internal/billing/staff/documents/'+first.body.id),staffKey).expect(200);assert.equal(detail.body.snapshot.legacyUnverifiedCents,'3030');assert.equal(detail.body.snapshot.lines.filter((line:{source:string})=>line.source==='PENDING_SELECTION').length,1);assert.equal((await db.checkout.findUniqueOrThrow({where:{id:pending}})).status,'PENDING');
 await internal(request(server).get('/internal/billing/staff/documents/'+receiptId+'/pdf'),staffKey).expect(403);
 open=false;await internal(request(server).post(path),staffKey).set('Idempotency-Key',randomUUID()).send({}).expect(404);open=true;
});
it('PDF de boleta pequeña tiene altura ajustada al contenido y conserva el ancho de 80 mm',async()=>{
 const row=await db.demoDocument.findUniqueOrThrow({where:{id:receiptId}});
 const pdf=await app.get(BillingPdf).render(row,'80MM');
 const box=/\/MediaBox\s*\[0 0 226\.77\d* (\d+(?:\.\d+)?)/.exec(pdf.toString('latin1'));
 assert.ok(box);assert.ok(Number(box[1])<450);assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g)||[]).length,1);
});
it('PDF pagina consumos largos conservando el ancho térmico y sin truncar por una altura fija',async()=>{
 const row=await db.demoDocument.findUniqueOrThrow({where:{id:receiptId}});const snapshot=row.snapshot as unknown as {lines:Record<string,unknown>[]};
 const long={...row,snapshot:{...row.snapshot as object,lines:Array.from({length:80},(_,index)=>({...snapshot.lines[0],name:'Plato de prueba de paginación '+index,notes:'Observaciones de prueba. '.repeat(10)}))}} as typeof row;
 const pdf=await app.get(BillingPdf).render(long,'80MM');assert.ok((pdf.toString('latin1').match(/\/Type \/Page\b/g)||[]).length>1);assert.match(pdf.toString('latin1'),/\/MediaBox\s*\[0 0 226\.77/);
});
it('administración filtra sin exponer PII en listas, y mozo/cliente no obtienen privilegios',async()=>{
 const path='/internal/billing/admin/documents';await request(server).get(path).expect(401);await internal(request(server).get(path),staffKey).expect(401);
 const list=await internal(request(server).get(path+'?orderId='+first+'&kind=BOLETA')).expect(200);assert.equal(list.body.data.length,1);assert.equal(list.body.data[0].id,receiptId);assert.ok(!JSON.stringify(list.body).includes('12345678'));
 await internal(request(server).get(path+'?dni=12345678')).expect(400);await internal(request(server).get(path+'?from=2026-02-31')).expect(400);
});
it('instantánea inmutable y anulación controlada con auditoría, sin devolución ni reemisión por el mismo pago',async()=>{
 const original=await db.demoDocument.findUniqueOrThrow({where:{id:receiptId}});await assert.rejects(db.demoDocument.update({where:{id:receiptId},data:{snapshot:{changed:true}}}));
 const path='/internal/billing/admin/documents/'+receiptId+'/void';await internal(request(server).post(path),staffKey).send({reason:'Prueba de corrección'}).expect(401);await internal(request(server).post(path)).send({reason:'corto'}).expect(400);
 await internal(request(server).post(path)).send({reason:'Error de receptor detectado en la prueba.'}).expect(201);const result=await internal(request(server).get('/internal/billing/admin/documents/'+receiptId)).expect(200);assert.equal(result.body.status,'VOID');assert.equal(result.body.audit.length,2);assert.deepEqual(result.body.snapshot,original.snapshot);
 await issue(first,{kind:'BOLETA',name:'Nuevo receptor'}).expect(409);assert.equal((await db.checkout.findUniqueOrThrow({where:{orderId:first}})).status,'PAID');
 await assert.rejects(db.demoDocument.update({where:{id:receiptId},data:{status:'ISSUED'}}));
});
it('mozo imprime comprobante de una visita vigente con auditoría, sin obtener el detalle privado',async()=>{
 const row=await db.demoDocument.findFirstOrThrow({where:{orders:{some:{orderId:second}},kind:'FACTURA'}});
 const path='/internal/billing/staff/documents/'+row.id+'/print';
 await request(server).get(path).expect(401);await internal(request(server).get('/internal/billing/staff/documents/'+row.id),staffKey).expect(403);
 open=false;await internal(request(server).get(path),staffKey).expect(404);open=true;
 const response=await internal(request(server).get(path),staffKey).buffer(true).parse((res,done)=>{const chunks:Buffer[]=[];res.on('data',(b:Buffer)=>chunks.push(b));res.on('end',()=>done(null,Buffer.concat(chunks)));}).expect(200).expect('Content-Type',/application\/pdf/).expect('Cache-Control','no-store');
 assert.equal((response.body as Buffer).subarray(0,5).toString(),'%PDF-');assert.equal(await db.documentAudit.count({where:{documentId:row.id,action:'PRINTED',actorRole:'WAITER'}}),1);
 await internal(request(server).get('/internal/billing/staff/documents/'+receiptId+'/print'),staffKey).expect(409);
});
it('detalle de pedidos para mozo conserva precios históricos, método real y metadatos de comprobantes',async()=>{
 const key=process.env.ORDER_STAFF_SERVICE_KEY!;await request(server).get('/internal/staff/orders?tableId='+table).expect(401);
 await db.checkout.update({where:{orderId:second},data:{settledMethod:'YAPE'}});
 const response=await request(server).get('/internal/staff/orders?tableId='+table).auth(key,{type:'bearer'}).expect(200);
 const order=response.body.data.find((row:{id:string})=>row.id===second);assert.equal(order.totalCents,'3030');assert.equal(order.paidCents,'3030');assert.deepEqual(order.payments,[{method:'YAPE',amountCents:'3030'}]);assert.equal(order.documents[0].kind,'FACTURA');assert.ok(!JSON.stringify(response.body).includes('12345678'));assert.ok(!JSON.stringify(response.body).includes('receiver'));
});

it('rankeos de platos por hora de Lima suman por producto y excluyen cancelados y bebidas', async () => {
 const dayProduct=randomUUID(),weekProduct=randomUUID(),monthProduct=randomUUID(),drink=randomUUID(),cancelled=randomUUID();
 const rows = [
  {id:dayProduct,name:'Causa anterior',quantity:2,paidAt:'2026-03-18T06:00:00Z'},
  {id:dayProduct,name:'Causa limeña',quantity:4,paidAt:'2026-03-18T10:00:00Z'},
  {id:weekProduct,name:'Lomo saltado',quantity:8,paidAt:'2026-03-18T04:59:00Z'},
  {id:monthProduct,name:'Ají de gallina',quantity:14,paidAt:'2026-03-05T18:00:00Z'},
  {id:drink,name:'Chicha morada',quantity:40,paidAt:'2026-03-18T10:30:00Z'},
  {id:cancelled,name:'Anulado',quantity:99,paidAt:'2026-03-18T11:00:00Z'},
 ];
 for(const row of rows){
  const totalCents=BigInt(row.quantity)*1000n;
  const order=await db.order.create({data:{id:randomUUID(),clientGrantId:grant,diningSessionId:visit,tableId:table,tableNumber:10,fulfillment:'DINE_IN',status:row.id===cancelled?'CANCELLED':'PENDING',totalCents,idempotencyKey:randomUUID(),requestHash:'f'.repeat(64),items:{create:{id:randomUUID(),productId:row.id,name:row.name,quantity:row.quantity,unitPriceCents:1000n,subtotalCents:totalCents}}}});
  owned.push(order.id);
  await db.checkout.create({data:{id:randomUUID(),clientGrantId:grant,diningSessionId:visit,tableId:table,tableNumber:10,method:'CASH',status:'PAID',paidAt:new Date(row.paidAt),totalCents,request:{},snapshot:{},requestHash:'f'.repeat(64),idempotencyKey:randomUUID(),expiresAt:new Date('2026-03-30'),orderId:order.id}});
 }
 const summary=await app.get(AdminSalesSummary).get([drink],new Date('2026-03-18T12:00:00Z'));
 assert.deepEqual(summary.topDishes.day,{productId:dayProduct,name:'Causa limeña',quantity:6,totalCents:'6000'});
 assert.equal(summary.topDishes.week?.productId,weekProduct);
 assert.equal(summary.topDishes.month?.productId,monthProduct);
 assert.deepEqual(summary.bestSellers.map(dish=>dish.productId),[monthProduct,weekProduct,dayProduct]);
 const path='/internal/billing/assistant/sales';
 const missing=randomUUID();
 const ids=[dayProduct,weekProduct,monthProduct,cancelled,missing];
 await request(server).post(path).send({ids,period:'all'}).expect(401);
 await internal(request(server).post(path)).send({ids,period:'unknown'}).expect(400);
 const sales=await internal(request(server).post(path)).send({ids,period:'all'}).expect(201);
 assert.deepEqual(sales.body,{data:[6,8,14,0,0].map((quantity,index)=>({productId:ids[index],quantity}))});
 const invalid = '/internal/billing/admin/summary?beverageId=invalido';
 await request(server).get(invalid).expect(401);
 await internal(request(server).get(invalid)).expect(400);
});
