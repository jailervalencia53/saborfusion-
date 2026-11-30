import 'reflect-metadata';
import assert from 'node:assert/strict';
import { before,after,beforeEach,it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createServer,type Server } from 'node:http';
import { Test } from '@nestjs/testing';
import { ValidationPipe,type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma.service';
import { equalParts } from '../src/accounts/contracts';
const token='c'.repeat(64),second='d'.repeat(64),grant=randomUUID(),other=randomUUID(),table=randomUUID(),product=randomUUID(),staff='s'.repeat(48),admin='a'.repeat(48);
let visit='',app:INestApplication,db:PrismaService,server:Server,upstream:Server,available=true;
const visits:string[]=[];
const cashier=(path:string,body?:object,key=randomUUID())=>request(server).post('/internal/cashier/'+path).auth('z'.repeat(48),{type:'bearer'}).set('X-Cashier-Actor','cashier:'+'f'.repeat(64)).set('Idempotency-Key',key).send(body??{});
const req=(method:'get'|'post',path:string,body?:object,credential=token,key=randomUUID())=>{const r=request(server)[method](path).auth(credential,{type:'bearer'});return method==='post'?r.set('Idempotency-Key',key).send(body??{}):r;};
async function share(quantity=1){const body={fulfillment:'DINE_IN',items:[{productId:product,quantity,notes:'Observación privada'}]};const quote=await req('post','/orders/quote',body).expect(201);const checkout=await req('post','/orders/checkouts',{...body,quoteHash:quote.body.quoteHash,method:'DEMO_DIGITAL'}).expect(201);await req('post',`/account/selections/${checkout.body.checkout.id}/share`).expect(201);return checkout.body.checkout.id as string;}
async function plan(body:object={mode:'ALL'}){return (await req('post','/account/plans',body).expect(201)).body as {parts:{id:string;amountCents:string}[]};}
async function pay(id:string,credential=token,method='YAPE',receipt?:object){await req('post',`/account/parts/${id}/reserve`,{method,...(receipt?{receipt}:{})},credential).expect(201);return req('post',`/account/parts/${id}/pay`,{},credential).expect(201);}
before(async()=>{
 if(!process.env.ORDER_DATABASE_URL||!new URL(process.env.ORDER_DATABASE_URL).pathname.endsWith('_test'))throw Error('Solo base _test');
 upstream=createServer(async(req,res)=>{res.setHeader('Content-Type','application/json');if(req.url?.startsWith('/products/')){if(!available){res.statusCode=404;res.end('{}');return;}res.end(JSON.stringify({id:product,name:'Producto compartido',price:'10.01',currency:'PEN',available:true}));return;}
 if(req.url==='/internal/staff/tables'){res.end(JSON.stringify({data:[{id:table,number:8,capacity:8,active:true,session:{id:visit}}]}));return;}
 let raw='';for await(const chunk of req)raw+=chunk;const input=JSON.parse(raw) as {token?:string;grantId?:string};const id=input.grantId??(input.token===token?grant:input.token===second?other:null);if(!id){res.statusCode=401;res.end('{}');return;}res.end(JSON.stringify({grantId:id,diningSessionId:visit,tableId:table,tableNumber:8,fulfillment:'DINE_IN',expiresAt:new Date(Date.now()+600000).toISOString()}));});await new Promise<void>(r=>upstream.listen(0,'127.0.0.1',r));const address=upstream.address();assert.ok(address&&typeof address==='object');const url='http://127.0.0.1:'+address.port;
 Object.assign(process.env,{CASHIER_ORDER_SERVICE_KEY:'z'.repeat(48),NODE_ENV:'test',TABLE_SERVICE_URL:url,MENU_SERVICE_URL:url,TABLE_ORDER_SERVICE_KEY:'t'.repeat(48),TABLE_STAFF_SERVICE_KEY:'v'.repeat(48),BILLING_STAFF_SERVICE_KEY:staff,BILLING_ADMIN_SERVICE_KEY:admin,ORDER_STAFF_SERVICE_KEY:'o'.repeat(48),ORDER_OUTBOX_ENABLED:'false',RABBITMQ_USER:'test',RABBITMQ_PASSWORD:'test'});
 const {AppModule}=await import('../src/app.module.js');const module=await Test.createTestingModule({imports:[AppModule]}).compile();app=module.createNestApplication();app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();server=app.getHttpServer() as Server;db=app.get(PrismaService);
});
beforeEach(()=>{visit=randomUUID();visits.push(visit);available=true;});
after(async()=>{try{if(db){const docs=await db.demoDocument.findMany({where:{diningSessionId:{in:visits}},select:{id:true}});const ids=docs.map(d=>d.id);await db.sharedDocumentPayment.deleteMany({where:{documentId:{in:ids}}});await db.documentPayment.deleteMany({where:{documentId:{in:ids}}});await db.documentOrder.deleteMany({where:{documentId:{in:ids}}});await db.documentAudit.deleteMany({where:{documentId:{in:ids}}});await db.demoDocument.deleteMany({where:{id:{in:ids}}});await db.sharedAllocation.deleteMany({where:{part:{sessionId:{in:visits}}}});await db.sharedPart.deleteMany({where:{sessionId:{in:visits}}});await db.sharedUnit.deleteMany({where:{charge:{sessionId:{in:visits}}}});await db.sharedCharge.deleteMany({where:{sessionId:{in:visits}}});await db.sharedOperation.deleteMany({where:{sessionId:{in:visits}}});const orders=await db.order.findMany({where:{diningSessionId:{in:visits}},select:{id:true}});const orderIds=orders.map(o=>o.id);await db.checkout.deleteMany({where:{diningSessionId:{in:visits}}});await db.orderStatusEvent.deleteMany({where:{orderId:{in:orderIds}}});await db.outboxEvent.deleteMany({where:{orderId:{in:orderIds}}});await db.orderItem.deleteMany({where:{orderId:{in:orderIds}}});await db.order.deleteMany({where:{id:{in:orderIds}}});await db.sessionCheckoutGate.deleteMany({where:{sessionId:{in:visits}}});}}finally{await app?.close();upstream?.closeAllConnections();await new Promise<void>(r=>upstream?.close(()=>r()));}});
it('divide céntimos exactamente entre dos, tres y treinta personas',()=>{assert.deepEqual(equalParts(10001n,3),[3334n,3334n,3333n]);for(const n of [2,3,4,8,30]){const parts=equalParts(10001n,n);assert.equal(parts.reduce((s,a)=>s+a,0n),10001n);assert.ok(parts.every(p=>p>0n));}assert.throws(()=>equalParts(1n,2));});
it('pago completo crea un pedido y un evento outbox',async()=>{await share();const {parts}=await plan();await pay(parts[0]!.id);assert.equal(await db.order.count({where:{diningSessionId:visit}}),1);const row=await req('get','/account').expect(200);assert.equal(row.body.paidCents,'1001');assert.equal(row.body.balanceCents,'0');assert.equal(row.body.state,'PAID');assert.equal(await db.outboxEvent.count({where:{orderId:row.body.charges[0].orderId,type:'order.created'}}),1);});
it('división igual con dos clientes y métodos Yape y efectivo',async()=>{await share(3);const {parts}=await plan({mode:'EQUAL',people:2});assert.deepEqual(parts.map(p=>p.amountCents),['1502','1501']);await pay(parts[0]!.id);assert.equal(await db.order.count({where:{diningSessionId:visit}}),0);await req('post',`/account/parts/${parts[1]!.id}/reserve`,{method:'CASH'},second).expect(201);await req('post',`/account/parts/${parts[1]!.id}/pay`,{},second).expect(409);await request(server).post(`/internal/accounts/staff/parts/${parts[1]!.id}/confirm-cash`).auth(staff,{type:'bearer'}).set('X-Billing-Actor','waiter-test').set('Idempotency-Key',randomUUID()).expect(201);const view=await req('get','/account').expect(200);assert.equal(view.body.paidCents,'3003');assert.equal(view.body.balanceCents,'0');});
it('división por productos respeta unidades iguales y cantidades parciales',async()=>{await share(3);const view=await req('get','/account');const ids=view.body.charges[0].units.map((u:{id:string})=>u.id);const {parts}=await plan({mode:'PRODUCT',unitIds:ids.slice(0,2)});assert.equal(parts[0]!.amountCents,'2002');await pay(parts[0]!.id);const next=await req('get','/account');assert.equal(next.body.freeCents,'1001');await req('post','/account/plans',{mode:'PRODUCT',unitIds:ids.slice(0,1)}).expect(409);});
it('producto compartido conserva fracciones sin duplicar céntimos',async()=>{await share();const view=await req('get','/account');const {parts}=await plan({mode:'PRODUCT',unitIds:[view.body.charges[0].units[0].id],people:3});assert.deepEqual(parts.map(p=>p.amountCents),['334','334','333']);for(const p of parts)await pay(p.id);assert.equal((await req('get','/account')).body.balanceCents,'0');});
it('abonos parciales y mixtos no envían cocina antes de completar',async()=>{await share();const a=await plan({mode:'AMOUNT',amountCents:400});await pay(a.parts[0]!.id,token,'CARD');assert.equal((await req('get','/account')).body.state,'PARTIALLY_PAID');assert.equal(await db.order.count({where:{diningSessionId:visit}}),0);const b=await plan();assert.equal(b.parts[0]!.amountCents,'601');await pay(b.parts[0]!.id,second);assert.equal(await db.order.count({where:{diningSessionId:visit}}),1);});
it('doble clic y reintentos simultáneos no duplican pagos ni pedidos',async()=>{await share();const {parts}=await plan();const id=parts[0]!.id;await req('post',`/account/parts/${id}/reserve`,{method:'YAPE'}).expect(201);const key=randomUUID();const responses=await Promise.all([req('post',`/account/parts/${id}/pay`,{},token,key),req('post',`/account/parts/${id}/pay`,{},token,key)]);assert.ok(responses.every(r=>r.status===201));assert.equal(await db.order.count({where:{diningSessionId:visit}}),1);assert.equal(await db.sharedPart.count({where:{sessionId:visit,status:'PAID'}}),1);});
it('dos clientes concurrentes no reservan la misma parte',async()=>{await share();const {parts}=await plan();const id=parts[0]!.id;const replies=await Promise.all([req('post',`/account/parts/${id}/reserve`,{method:'YAPE'}),req('post',`/account/parts/${id}/reserve`,{method:'CARD'},second)]);assert.deepEqual(replies.map(r=>r.status).sort(),[201,409]);});
it('planes concurrentes no asignan dos veces el saldo',async()=>{await share();const replies=await Promise.all([req('post','/account/plans',{mode:'ALL'}),req('post','/account/plans',{mode:'ALL'},second)]);assert.deepEqual(replies.map(r=>r.status).sort(),[201,409]);});
it('expiración libera reservas y bloquea confirmar dinero vencido',async()=>{await share();const {parts}=await plan();await req('post',`/account/parts/${parts[0]!.id}/reserve`,{method:'YAPE'}).expect(201);await db.sharedPart.update({where:{id:parts[0]!.id},data:{expiresAt:new Date(Date.now()-1000)}});const view=await req('get','/account');assert.equal(view.body.freeCents,'1001');assert.equal(view.body.parts[0].status,'EXPIRED');await req('post',`/account/parts/${parts[0]!.id}/pay`).expect(409);assert.equal((await plan()).parts[0]!.amountCents,'1001');});
it('cancelar conserva auditoría y un pago confirmado no se anula como devolución',async()=>{await share();const a=await plan();await req('post',`/account/parts/${a.parts[0]!.id}/cancel`,{reason:'Cancelación controlada de la reserva.'}).expect(201);assert.equal(await db.sharedOperation.count({where:{sessionId:visit,action:'CANCEL'}}),1);const b=await plan();await pay(b.parts[0]!.id);await req('post',`/account/parts/${b.parts[0]!.id}/cancel`,{reason:'No debe devolver dinero automáticamente.'}).expect(409);});
it('comprobantes parciales reservan exactamente el aporte y no el pago de otra persona',async()=>{await share();const {parts}=await plan({mode:'EQUAL',people:2});await pay(parts[0]!.id,token,'YAPE',{kind:'BOLETA',name:'Prueba',dni:'12345678'});const issued=await req('post',`/account/parts/${parts[0]!.id}/documents`,{kind:'BOLETA',name:'Prueba',dni:'12345678'}).expect(201);assert.equal(issued.body.totalCents,'501');await req('get','/documents/'+issued.body.id,undefined,second).expect(404);await req('post',`/account/parts/${parts[0]!.id}/documents`,{kind:'FACTURA',ruc:'20999999999',businessName:'Prueba'}).expect(409);await req('post',`/account/parts/${parts[1]!.id}/documents`,{kind:'BOLETA'},second).expect(404);await req('get','/documents/'+issued.body.id+'/pdf?format=80MM').expect('Content-Type',/pdf/).expect(200);});
it('cuenta privada no revela notas, claves, propietarios ni documentos ajenos',async()=>{await share();const {parts}=await plan();await pay(parts[0]!.id,token,'YAPE',{kind:'BOLETA',name:'Nombre privado',dni:'12345678'});await req('post',`/account/parts/${parts[0]!.id}/documents`,{kind:'BOLETA',name:'Nombre privado',dni:'12345678'}).expect(201);const response=await req('get','/account',undefined,second);const text=JSON.stringify(response.body);for(const secret of ['Observación privada','Nombre privado','12345678',grant,token,'requestHash'])assert.ok(!text.includes(secret));assert.equal(response.body.parts.length,0);});
it('cierre de mesa con selección compartida pendiente queda bloqueado',async()=>{await share();await request(server).post(`/internal/staff/tables/${table}/sessions/${visit}/close-check`).auth('o'.repeat(48),{type:'bearer'}).expect(409);});
it('pago anticipado individual conserva su funcionamiento y no se recobra',async()=>{const body={fulfillment:'DINE_IN',items:[{productId:product,quantity:1}]};const quote=await req('post','/orders/quote',body);const c=await req('post','/orders/checkouts',{...body,quoteHash:quote.body.quoteHash,method:'DEMO_DIGITAL'});const paid=await req('post',`/orders/checkouts/${c.body.checkout.id}/demo-pay`).expect(200);await req('post',`/orders/${paid.body.order.id}/documents`,{kind:'BOLETA'}).expect(201);const view=await req('get','/account');assert.equal(view.body.balanceCents,'0');await req('post','/account/plans',{mode:'ALL'}).expect(409);});
it('pago compartido no permite boleta completa del Checkout original',async()=>{await share();const {parts}=await plan();await pay(parts[0]!.id);const view=await req('get','/account');await req('post',`/orders/${view.body.charges[0].orderId}/documents`,{kind:'BOLETA'}).expect(409);});
it('selección compartida no se puede pagar mediante el endpoint individual',async()=>{const id=await share();await req('post',`/orders/checkouts/${id}/demo-pay`).expect(409);});
it('precuenta refleja abono parcial, selección y saldo exactos',async()=>{await share();const {parts}=await plan({mode:'AMOUNT',amountCents:400});await pay(parts[0]!.id);const issued=await request(server).post(`/internal/billing/staff/tables/${table}/visits/${visit}/prebill`).auth(staff,{type:'bearer'}).set('X-Billing-Actor','waiter-test').set('Idempotency-Key',randomUUID()).expect(201);assert.equal(issued.body.totalCents,'1001');assert.equal(issued.body.paidCents,'400');assert.equal(issued.body.balanceCents,'601');});
it('validaciones bloquean sobrepago, capacidad, opciones incompatibles e importes del navegador',async()=>{await share();await req('post','/account/plans',{mode:'AMOUNT',amountCents:1002}).expect(409);await req('post','/account/plans',{mode:'EQUAL',people:9}).expect(400);await req('post','/account/plans',{mode:'ALL',totalCents:1}).expect(400);await req('post','/account/plans',{mode:'EQUAL'}).expect(400);});
it('producto agotado bloquea cobro y pago al finalizar no puede habilitarse',async()=>{await share();const {parts}=await plan();await req('post',`/account/parts/${parts[0]!.id}/reserve`,{method:'YAPE'}).expect(201);available=false;await req('post',`/account/parts/${parts[0]!.id}/pay`).expect(409);await request(server).post('/internal/accounts/admin/end-payment').auth(admin,{type:'bearer'}).set('X-Billing-Actor','admin-test').send({enabled:true}).expect(400);});
it('mozo cancela una selección abandonada sin pagos, registra motivo y habilita el cierre',async()=>{const id=await share();const {parts}=await plan();await req('post',`/account/parts/${parts[0]!.id}/reserve`,{method:'CASH'},second).expect(201);await request(server).post(`/internal/accounts/staff/selections/${id}/cancel`).auth(staff,{type:'bearer'}).set('X-Billing-Actor','waiter-test').set('Idempotency-Key',randomUUID()).send({reason:'Selección abandonada, sin efectivo recibido.'}).expect(201);await request(server).post(`/internal/staff/tables/${table}/sessions/${visit}/close-check`).auth('o'.repeat(48),{type:'bearer'}).expect(200);assert.equal(await db.sharedOperation.count({where:{sessionId:visit,actor:'WAITER:waiter-test',action:'CANCEL_SELECTION'}}),1);});
it('mozo no cancela consumos con abonos confirmados ni inventa devoluciones',async()=>{const id=await share();const {parts}=await plan({mode:'AMOUNT',amountCents:100});await pay(parts[0]!.id);await request(server).post(`/internal/accounts/staff/selections/${id}/cancel`).auth(staff,{type:'bearer'}).set('X-Billing-Actor','waiter-test').set('Idempotency-Key',randomUUID()).send({reason:'No debe cancelar importes pagados.'}).expect(409);assert.equal((await req('get','/account')).body.paidCents,'100');});
it('histórico sin Checkout se conserva como inconsistencia, no como saldo cobrable',async()=>{const order=await db.order.create({data:{id:randomUUID(),clientGrantId:grant,diningSessionId:visit,tableId:table,tableNumber:8,fulfillment:'DINE_IN',status:'DELIVERED',totalCents:999n,idempotencyKey:randomUUID(),requestHash:'f'.repeat(64)}});const view=await req('get','/account');assert.equal(view.body.unverifiedCents,'999');assert.equal(view.body.freeCents,'0');await req('post','/account/plans',{mode:'ALL'}).expect(409);assert.equal((await db.order.findUniqueOrThrow({where:{id:order.id}})).totalCents,999n);});
it('completar la selección no duplica su precuenta ni suma dos veces sus pagos',async()=>{await share();const {parts}=await plan();await pay(parts[0]!.id);const issued=await request(server).post(`/internal/billing/staff/tables/${table}/visits/${visit}/prebill`).auth(staff,{type:'bearer'}).set('X-Billing-Actor','waiter-test').set('Idempotency-Key',randomUUID()).expect(201);assert.equal(issued.body.totalCents,'1001');assert.equal(issued.body.paidCents,'1001');assert.equal(issued.body.balanceCents,'0');});
it('factura parcial, vínculo posterior al pedido y anulación conservan la reserva del pago',async()=>{await share();const {parts}=await plan({mode:'EQUAL',people:2});await pay(parts[0]!.id,token,'YAPE',{kind:'FACTURA',ruc:'20999999999',businessName:'Entidad de prueba'});const invoice=await req('post',`/account/parts/${parts[0]!.id}/documents`,{kind:'FACTURA',ruc:'20999999999',businessName:'Entidad de prueba'}).expect(201);await pay(parts[1]!.id,second,'CARD');const order=await db.order.findFirstOrThrow({where:{diningSessionId:visit}});assert.equal(await db.documentOrder.count({where:{documentId:invoice.body.id,orderId:order.id}}),1);await request(server).post('/internal/billing/admin/documents/'+invoice.body.id+'/void').auth(admin,{type:'bearer'}).set('X-Billing-Actor','admin-test').send({reason:'Anulación de prueba sin devolución de dinero.'}).expect(201);await req('post',`/account/parts/${parts[0]!.id}/documents`,{kind:'BOLETA'}).expect(409);assert.equal((await req('get','/account')).body.balanceCents,'0');});
it('fallo del outbox revierte pago compartido y pedido, conserva reserva y registra error seguro',async()=>{await share();const {parts}=await plan();const id=parts[0]!.id;await req('post',`/account/parts/${id}/reserve`,{method:'YAPE'}).expect(201);
 await db.$executeRawUnsafe(`CREATE FUNCTION accounts_fail_outbox() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'shared outbox test rollback'; END $$`);
 try{await db.$executeRawUnsafe(`CREATE TRIGGER accounts_fail_outbox BEFORE INSERT ON "OutboxEvent" FOR EACH ROW EXECUTE FUNCTION accounts_fail_outbox()`);await req('post',`/account/parts/${id}/pay`).expect(503);assert.equal((await db.sharedPart.findUniqueOrThrow({where:{id}})).status,'RESERVED');assert.equal(await db.order.count({where:{diningSessionId:visit}}),0);assert.equal(await db.sharedOperation.count({where:{sessionId:visit,action:'ERROR'}}),1);}finally{await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS accounts_fail_outbox ON "OutboxEvent"');await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS accounts_fail_outbox()');}
 await req('post',`/account/parts/${id}/pay`).expect(201);
});
it('caja rechaza accesos de mozo y cobros insuficientes, y no crea pedidos antes de pagar',async()=>{
 const body={fulfillment:'DINE_IN',items:[{productId:product,quantity:1,notes:''}]};
 const quote=await req('post','/orders/quote',body).expect(201);
 const created=await req('post','/orders/checkouts',{...body,quoteHash:quote.body.quoteHash,method:'CASH'}).expect(201);
 const id=created.body.checkout.id as string;
 await request(server).post(`/internal/cashier/checkouts/${id}/settle`).auth(staff,{type:'bearer'}).set('X-Cashier-Actor','cashier:'+'f'.repeat(64)).send({method:'CASH',receivedCents:2000}).expect(401);
 await cashier(`checkouts/${id}/settle`,{method:'CASH',receivedCents:1000}).expect(400);
 assert.equal(await db.order.count({where:{diningSessionId:visit}}),0);
 const results=await Promise.all([
  cashier(`checkouts/${id}/settle`,{method:'CASH',receivedCents:2000}),
  request(server).post(`/internal/staff/checkouts/${id}/confirm-cash`).auth('o'.repeat(48),{type:'bearer'}).send({receivedCents:2000}),
 ]);
 assert.ok(results.every(r=>[200,201].includes(r.status)));
 assert.equal(await db.order.count({where:{diningSessionId:visit}}),1);
 const saved=await db.checkout.findUniqueOrThrow({where:{id}});assert.equal(saved.receivedCents,2000n);assert.equal(saved.changeCents,999n);
 assert.equal(await db.outboxEvent.count({where:{orderId:saved.orderId!,type:'order.created'}}),1);
});
it('caja conserva Yape y efectivo en una misma cuenta dividida sin duplicar pagos concurrentes',async()=>{
 await share(3);const {parts}=await plan({mode:'EQUAL',people:2});
 await req('post',`/account/parts/${parts[0]!.id}/reserve`,{method:'CASH'}).expect(201);
 await cashier(`parts/${parts[0]!.id}/settle`,{method:'YAPE'}).expect(201);
 assert.equal(await db.order.count({where:{diningSessionId:visit}}),0);
 await req('post',`/account/parts/${parts[1]!.id}/reserve`,{method:'CASH'},second).expect(201);
 const outcomes=await Promise.all([
  cashier(`parts/${parts[1]!.id}/settle`,{method:'CASH',receivedCents:2000}),
  request(server).post(`/internal/accounts/staff/parts/${parts[1]!.id}/confirm-cash`).auth(staff,{type:'bearer'}).set('X-Billing-Actor','waiter-test').set('Idempotency-Key',randomUUID()),
 ]);
 assert.ok(outcomes.every(r=>r.status===201));
 assert.equal(await db.order.count({where:{diningSessionId:visit}}),1);
 const view=await request(server).get(`/internal/cashier/tables/${table}/visits/${visit}`).auth('z'.repeat(48),{type:'bearer'}).set('X-Cashier-Actor','cashier:'+'f'.repeat(64)).expect(200);
 assert.deepEqual([...view.body.paidMethods].sort(),['CASH','YAPE']);assert.equal(view.body.account.paidCents,'3003');assert.equal(view.body.account.balanceCents,'0');
 assert.equal(await db.sharedPart.count({where:{sessionId:visit,status:'PAID'}}),2);
});
it('mantiene las porciones de una selección compartida hasta completar todos sus pagos',async()=>{
 const stock=()=>request(server).post('/internal/inventory/lookup').auth(admin,{type:'bearer'}).send({ids:[product]}).expect(201);
 const before=(await stock()).body[0];
 await request(server).patch('/internal/inventory/'+product).auth(admin,{type:'bearer'}).send({quantity:before.reserved+2,version:before.version}).expect(200);
 try{
  await share(2);
  const held=(await stock()).body[0];
  assert.equal(held.reserved,before.reserved+2);
  assert.equal(held.availableQuantity,0);
  const {parts}=await plan({mode:'EQUAL',people:2});
  await pay(parts[0]!.id);
  assert.equal((await stock()).body[0].quantity,held.quantity);
  await pay(parts[1]!.id,second);
  const settled=(await stock()).body[0];
  assert.equal(settled.quantity,held.quantity-2);
  assert.equal(settled.reserved,before.reserved);
 }finally{
  await db.productStock.deleteMany({where:{productId:product}});
 }
});
it('caja registra tarjeta simulada en el propietario y la entrega repetida no duplica transiciones',async()=>{
 const body={fulfillment:'DINE_IN',items:[{productId:product,quantity:1,notes:''}]};const quote=await req('post','/orders/quote',body).expect(201);
 const created=await req('post','/orders/checkouts',{...body,quoteHash:quote.body.quoteHash,method:'CASH'}).expect(201);
 const paid=await cashier(`checkouts/${created.body.checkout.id}/settle`,{method:'CARD'}).expect(201);const id=paid.body.order.id as string;
 assert.equal(paid.body.checkout.settledMethod,'CARD');assert.equal(paid.body.checkout.receivedCents,null);
 await cashier(`orders/${id}/deliver`).expect(409);
 await db.order.update({where:{id},data:{status:'READY',version:3,fulfillment:'TAKEAWAY'}});
 await cashier(`orders/${id}/deliver`).expect(201);await cashier(`orders/${id}/deliver`).expect(201);
 assert.equal((await db.order.findUniqueOrThrow({where:{id}})).version,4);
 assert.equal(await db.orderStatusEvent.count({where:{orderId:id,status:'DELIVERED'}}),1);
});

it('Plin se guarda en los aportes del cliente y cuando Caja confirma el cobro', async () => {
  await share(2);
  const {parts}=await plan({mode:'EQUAL',people:2});
  const firstId=parts[0]!.id, secondId=parts[1]!.id;
  await pay(firstId,token,'PLIN');
  assert.equal(await db.order.count({where:{diningSessionId:visit}}),0);
  await req('post','/account/parts/'+secondId+'/reserve',{method:'CASH'},second).expect(201);
  await cashier('parts/'+secondId+'/settle',{method:'PLIN'}).expect(201);
  assert.equal(await db.order.count({where:{diningSessionId:visit}}),1);
  const payments=await db.sharedPart.findMany({where:{id:{in:[firstId,secondId]}}});
  assert.equal(payments.length,2);
  assert.ok(payments.every(row=>row.method==='PLIN'&&row.status==='PAID'));
  assert.equal(await db.sharedDocumentPayment.count({where:{partId:{in:[firstId,secondId]}}}),2);

  const body={fulfillment:'DINE_IN',items:[{productId:product,quantity:1,notes:''}]};
  const quote=await req('post','/orders/quote',body).expect(201);
  const opened=await req('post','/orders/checkouts',{...body,quoteHash:quote.body.quoteHash,method:'CASH'}).expect(201);
  const paid=await cashier('checkouts/'+opened.body.checkout.id+'/settle',{method:'PLIN'}).expect(201);
  assert.equal(paid.body.checkout.settledMethod,'PLIN');
  const tracking=await req('get','/orders/'+paid.body.order.id+'/tracking').expect(200);
  assert.equal(tracking.body.payment.method,'PLIN');
});

it('efectivo confirmado por caja emite una boleta del aporte y no duplica al competir con mozo',async()=>{
 await share();const {parts}=await plan();const id=parts[0]!.id;
 await req('post',`/account/parts/${id}/reserve`,{method:'CASH',receipt:{kind:'BOLETA',dni:'12345678'}}).expect(201);
 assert.equal(await db.sharedDocumentPayment.count({where:{partId:id}}),0);
 const replies=await Promise.all([cashier('parts/'+id+'/settle',{method:'CASH',receivedCents:2000}),request(server).post(`/internal/accounts/staff/parts/${id}/confirm-cash`).auth(staff,{type:'bearer'}).set('X-Billing-Actor','waiter-test').set('Idempotency-Key',randomUUID())]);
 assert.ok(replies.every(r=>r.status===201||r.status===200));const links=await db.sharedDocumentPayment.findMany({where:{partId:id},include:{document:true}});assert.equal(links.length,1);assert.equal((links[0]!.document.snapshot as any).receiver.dni,'12345678');
 const list=await req('get',`/account/parts/${id}/documents`).expect(200);assert.equal(list.body.data[0].id,links[0]!.documentId);
});
