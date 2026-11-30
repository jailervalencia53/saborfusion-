import {ConfigService} from '@nestjs/config';
import {Prisma} from '../src/generated/prisma/client';
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { before,after,it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { type INestApplication,ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaService } from '../src/prisma.service';
import { OutboxService } from '../src/outbox.service';
import {BillingService} from '../src/billing/billing.service';
let app:INestApplication;let db:PrismaService;let server:Server;let upstream:Server;
const token='a'.repeat(64),otherToken='b'.repeat(64),grant=randomUUID(),otherGrant=randomUUID(),session=randomUUID(),table=randomUUID(),product=randomUUID();
let price='10.10',available=true,open=true,revoked=false;let brokerFail=true;const published:string[]=[];const owned:string[]=[];
const body=()=>({fulfillment:'DINE_IN',items:[{productId:product,quantity:3,notes:'Sin sal'}]});
const quote=()=>request(server).post('/orders/quote').auth(token,{type:'bearer'}).send(body());
const post=(payload:object,key:string=randomUUID())=>({expect:async(status:number)=>{
 const created=await request(server).post('/orders/checkouts').auth(token,{type:'bearer'}).set('Idempotency-Key',key).send({...payload,method:'DEMO_DIGITAL'});
 if(created.status!==201){assert.equal(created.status,status,JSON.stringify(created.body));return created;}
 return request(server).post('/orders/checkouts/'+String(created.body.checkout.id)+'/demo-pay').auth(token,{type:'bearer'}).expect(status);
}});
before(async()=>{
  if(!process.env.ORDER_DATABASE_URL||!new URL(process.env.ORDER_DATABASE_URL).pathname.endsWith('_test'))throw new Error('Base de pruebas obligatoria');
  upstream=createServer(async(req,res)=>{
    res.setHeader('Content-Type','application/json');
    if(req.url==='/internal/tracking/receipts'){let raw='';for await(const chunk of req)raw+=String(chunk);const body=JSON.parse(raw) as {orderIds:string[]};res.end(JSON.stringify({data:body.orderIds.map(id=>({id,receivedAt:new Date().toISOString()}))}));return;}
    if(req.url?.startsWith('/products/')){res.statusCode=available?200:404;res.end(JSON.stringify({id:product,name:'Prueba',price,currency:'PEN',available}));return;}
    let raw='';for await(const chunk of req)raw+=String(chunk);const value=JSON.parse(raw) as {token:string;intent:string;grantId?:string};
    if(value.grantId)value.token=value.grantId===grant?token:value.grantId===otherGrant?otherToken:'';
    if(req.headers.authorization!=='Bearer '+token||revoked||!['a'.repeat(64),'b'.repeat(64)].includes(value.token)||(!open&&value.intent==='CREATE')){res.statusCode=401;res.end('{}');return;}
    res.end(JSON.stringify({grantId:value.token===token?grant:otherGrant,diningSessionId:session,tableId:table,tableNumber:1,fulfillment:'DINE_IN',expiresAt:new Date(Date.now()+600000).toISOString()}));
  });await new Promise<void>(resolve=>upstream.listen(0,'127.0.0.1',resolve));const address=upstream.address();assert.ok(address&&typeof address!=='string');const url=`http://127.0.0.1:${address.port}`;
  Object.assign(process.env,{NODE_ENV:'test',KITCHEN_SERVICE_URL:url,KITCHEN_TRACKING_SERVICE_KEY:'r'.repeat(48),ORDER_NOTIFICATION_SERVICE_KEY:'n'.repeat(48),MENU_SERVICE_URL:url,TABLE_SERVICE_URL:url,TABLE_ORDER_SERVICE_KEY:token,BILLING_ADMIN_SERVICE_KEY:'i'.repeat(48),ORDER_OUTBOX_ENABLED:'false',RABBITMQ_USER:'test',RABBITMQ_PASSWORD:'test',ORDER_ADMIN_ENABLED:'true',ORDER_MANAGER_API_KEY:'m'.repeat(64),ORDER_PREPARER_API_KEY:'p'.repeat(64),ORDER_DELIVERY_API_KEY:'d'.repeat(64),ORDER_KITCHEN_SERVICE_KEY:'k'.repeat(48),ORDER_STAFF_SERVICE_KEY:'s'.repeat(48)});
  const {AppModule}=await import('../src/app.module.js');const module=await Test.createTestingModule({imports:[AppModule]}).compile();app=module.createNestApplication();app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();db=app.get(PrismaService);server=app.getHttpServer() as Server;
  app.get(OutboxService).publish=async(_payload,id)=>{if(brokerFail)throw new Error('offline');published.push(id);};
});
after(async()=>{try{if(db){const docs=await db.demoDocument.findMany({where:{diningSessionId:session},select:{id:true}});const docIds=docs.map(d=>d.id);await db.documentAudit.deleteMany({where:{documentId:{in:docIds}}});await db.documentPayment.deleteMany({where:{documentId:{in:docIds}}});await db.documentOrder.deleteMany({where:{documentId:{in:docIds}}});await db.demoDocument.deleteMany({where:{id:{in:docIds}}});await db.checkout.deleteMany({where:{clientGrantId:{in:[grant,otherGrant]}}});await db.sessionCheckoutGate.deleteMany({where:{sessionId:session}});await db.orderStatusEvent.deleteMany({where:{orderId:{in:owned}}});await db.outboxEvent.deleteMany({where:{orderId:{in:owned}}});await db.orderItem.deleteMany({where:{orderId:{in:owned}}});await db.order.deleteMany({where:{id:{in:owned}}});}}finally{await app?.close();await new Promise<void>(resolve=>upstream?.close(()=>resolve()));}});
it('health y rol PostgreSQL exclusivo',async()=>{await request(server).get('/health').expect(200);const rows=await db.$queryRaw<{db:string}[]>`SELECT current_database() AS db`;assert.ok(rows[0]?.db.endsWith('_test'));});
it('la ruta anterior no permite crear pedidos nuevos sin pagar',async()=>{
 const q=await quote().expect(201);const key=randomUUID();
 const result=await request(server).post('/orders').auth(token,{type:'bearer'}).set('Idempotency-Key',key).send({...body(),quoteHash:q.body.quoteHash}).expect(409);
 assert.equal(result.body.code,'PAYMENT_REQUIRED');assert.equal(await db.order.count({where:{idempotencyKey:key}}),0);
});
it('rechaza QR o tableId sin autorización, precios del cliente, cantidades y duplicados',async()=>{
 await request(server).post('/orders/quote').send(body()).expect(401);
 await quote().expect(201);
 await request(server).post('/orders/quote').auth(token,{type:'bearer'}).send({...body(),tableId:table}).expect(400);
 for(const quantity of [0,100,1.5])await request(server).post('/orders/quote').auth(token,{type:'bearer'}).send({...body(),items:[{productId:product,quantity}]}).expect(400);
 await request(server).post('/orders/quote').auth(token,{type:'bearer'}).send({...body(),items:[{productId:product,quantity:1,price:1}]}).expect(400);
 await request(server).post('/orders/quote').auth(token,{type:'bearer'}).send({...body(),items:[body().items[0],body().items[0]]}).expect(400);
 await post({...body(),quoteHash:'f'.repeat(64)},'wrong').expect(400);
});
it('precios vigentes, agotados, sesión cerrada y modalidad autorizada',async()=>{
 const result=await quote().expect(201);assert.equal(result.body.totalCents,3030);price='10.20';await post({...body(),quoteHash:result.body.quoteHash}).expect(409);
 available=false;await quote().expect(409);available=true;open=false;await quote().expect(401);open=true;
 await request(server).post('/orders/quote').auth(token,{type:'bearer'}).send({...body(),fulfillment:'TAKEAWAY'}).expect(401);price='10.10';
});
it('persiste precios históricos y evento atómicamente; reintentos concurrentes crean un solo pedido',async()=>{
 const result=await quote().expect(201);const payload={...body(),quoteHash:result.body.quoteHash};const key=randomUUID();
 const responses=await Promise.all([post(payload,key).expect(200),post(payload,key).expect(200),post(payload,key).expect(200)]);for(const response of responses)assert.equal(response.status,200);
 const id=responses[0]!.body.order.id as string;owned.push(id);assert.ok(responses.every(response=>response.body.order.id===id));
 const stored=await db.order.findUniqueOrThrow({where:{id},include:{items:true}});assert.equal(stored.totalCents,3030n);assert.equal(stored.items[0]?.unitPriceCents,1010n);assert.equal(stored.status,'PENDING');assert.equal(await db.outboxEvent.count({where:{orderId:id,type:'order.created'}}),1);
 await post({...payload,items:[{productId:product,quantity:2}]},key).expect(409);
 await request(server).get('/orders/'+id).auth(otherToken,{type:'bearer'}).expect(404);await request(server).get('/orders/'+id).expect(401);
 open=false;const replay=await post(payload,key).expect(200);assert.equal(replay.body.replayed,true);await request(server).get('/orders/'+id).auth(token,{type:'bearer'}).expect(200);open=true;
 revoked=true;await request(server).get('/orders/'+id).auth(token,{type:'bearer'}).expect(401);revoked=false;
 price='11.00';assert.equal((await db.order.findUniqueOrThrow({where:{id}})).totalCents,3030n);price='10.10';
});
it('outbox conserva evento con broker caído y publica al recuperar conexión',async()=>{
 let row=await db.outboxEvent.findFirstOrThrow({where:{orderId:owned[0]!,type:'order.created'}});
 // Scope the worker to this suite's event; old _test fixtures must not starve it.
 const eventId=row.id;
 const scoped={$transaction:(work:(tx:Prisma.TransactionClient)=>Promise<void>)=>db.$transaction(tx=>work(new Proxy(tx,{get(target,key){if(key==='$queryRaw')return ()=>target.$queryRaw`SELECT id,type,payload FROM "OutboxEvent" WHERE id=${eventId}::uuid AND "publishedAt" IS NULL AND "nextAttemptAt"<=NOW() FOR UPDATE SKIP LOCKED`;return Reflect.get(target,key);}})))} as unknown as PrismaService;
 const worker=new OutboxService(scoped,app.get(ConfigService));worker.publish=app.get(OutboxService).publish;
 await worker.tick();row=await db.outboxEvent.findUniqueOrThrow({where:{id:eventId}});
 assert.equal(row.publishedAt,null);assert.equal(row.attempts,1);
 brokerFail=false;await db.outboxEvent.update({where:{id:row.id},data:{nextAttemptAt:new Date(0)}});await worker.tick();await worker.tick();row=await db.outboxEvent.findUniqueOrThrow({where:{id:row.id}});assert.ok(row.publishedAt);assert.ok(published.includes(row.id));
});
it('transacciones revierten pedido si falla la escritura del evento',async()=>{
 const q=await quote().expect(201);const key=randomUUID();
 // Un trigger temporal en la base exclusiva fuerza un fallo después de crear Order/OrderItem.
 await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION fail_test_outbox() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test rollback'; END $$`);
 await db.$executeRawUnsafe(`CREATE TRIGGER fail_test_outbox BEFORE INSERT ON "OutboxEvent" FOR EACH ROW EXECUTE FUNCTION fail_test_outbox()`);
 try{await post({...body(),quoteHash:q.body.quoteHash},key).expect(500);assert.equal(await db.order.count({where:{idempotencyKey:key}}),0);}finally{await db.$executeRawUnsafe('DROP TRIGGER fail_test_outbox ON "OutboxEvent"');await db.$executeRawUnsafe('DROP FUNCTION fail_test_outbox()');await db.checkout.updateMany({where:{clientGrantId:grant,idempotencyKey:key,status:'PENDING'},data:{status:'CANCELLED'}});}
});
it('protege cambios de estado por rol y restringe transiciones terminales',async()=>{
 const url='/admin/orders/'+owned[0]!+'/status';await request(server).patch(url).send({status:'ACCEPTED'}).expect(401);
 await request(server).patch(url).auth('d'.repeat(64),{type:'bearer'}).send({status:'ACCEPTED'}).expect(403);
 await request(server).patch(url).auth('p'.repeat(64),{type:'bearer'}).send({status:'READY'}).expect(409);
 for(const [status,key] of [['ACCEPTED','m'],['PREPARING','p'],['READY','p'],['DELIVERED','d']])await request(server).patch(url).auth(key!.repeat(64),{type:'bearer'}).send({status}).expect(200);
 await request(server).patch(url).auth('m'.repeat(64),{type:'bearer'}).send({status:'CANCELLED'}).expect(409);
});

it('contrato interno de cocina autentica, pagina y serializa cambios sin regresiones',async()=>{
 const q=await quote().expect(201);const created=await post({...body(),quoteHash:q.body.quoteHash}).expect(200);const id=created.body.order.id as string;owned.push(id);
 const path='/internal/kitchen/orders/'+id+'/status';const auth='Bearer '+'k'.repeat(48);
 await request(server).get('/internal/kitchen/orders').expect(401);
 await request(server).get('/internal/kitchen/orders').auth(token,{type:'bearer'}).expect(401);
 const list=await request(server).get('/internal/kitchen/orders').set('Authorization',auth).expect(200);assert.ok((list.body.data as {id:string}[]).some(row=>row.id===id));
 await request(server).patch(path).set('Authorization',auth).send({status:'READY',expectedVersion:0}).expect(409);
 await request(server).patch(path).set('Authorization',auth).send({status:'PREPARING',expectedVersion:0,tableId:table}).expect(400);
 const starts=await Promise.all([request(server).patch(path).set('Authorization',auth).send({status:'PREPARING',expectedVersion:0}),request(server).patch(path).set('Authorization',auth).send({status:'PREPARING',expectedVersion:0})]);assert.ok(starts.every(row=>row.status===200));assert.equal((await db.order.findUniqueOrThrow({where:{id}})).version,1);
 await request(server).patch(path).set('Authorization',auth).send({status:'READY',expectedVersion:0}).expect(409);
 const staff = 'Bearer ' + 's'.repeat(48);
 const delivery = '/internal/staff/orders/' + id + '/deliver';
 await request(server).get('/internal/staff/orders').query({tableId:table}).set('Authorization',auth).expect(401);
 await request(server).patch(delivery).set('Authorization',auth).expect(401);
 await request(server).patch(delivery).set('Authorization',staff).expect(409);
 const ready=await request(server).patch(path).set('Authorization',auth).send({status:'READY',expectedVersion:1}).expect(200);assert.equal(ready.body.version,2);
 await request(server).patch(path).set('Authorization',auth).send({status:'PREPARING',expectedVersion:2}).expect(409);
 assert.equal((await db.order.findUniqueOrThrow({where:{id}})).status,'READY');
 await request(server).patch(path).set('Authorization',auth).send({status:'READY',expectedVersion:1}).expect(200);
 const events = await db.outboxEvent.findMany({where:{orderId:id,type:'order.ready'}});
 assert.equal(events.length,1);
 assert.deepEqual(events[0]?.payload,{eventId:events[0]?.id,type:'order.ready',version:1,occurredAt:(await db.order.findUniqueOrThrow({where:{id}})).updatedAt.toISOString(),orderId:id,tableId:table,tableNumber:1});
 const staffList = await request(server).get('/internal/staff/orders').query({tableId:table}).set('Authorization',staff).expect(200);
 const row = staffList.body.data.find((value:{id:string})=>value.id===id);
 assert.equal(row.status,'READY');
 assert.equal(row.items[0].notes,'Sin sal');
 assert.ok(!('clientGrantId' in row));
 await request(server).patch(delivery).set('Authorization',staff).expect(200);
 await request(server).patch(delivery).set('Authorization',staff).expect(409);
 assert.equal((await db.order.findUniqueOrThrow({where:{id}})).status,'DELIVERED');
});

async function checkout(method='CASH'){
 const q=await quote().expect(201);
 return request(server).post('/orders/checkouts').auth(token,{type:'bearer'}).set('Idempotency-Key',randomUUID()).send({...body(),quoteHash:q.body.quoteHash,method}).expect(201);
}
it('seguimiento propio con historia y pago; dos clientes de la misma mesa no comparten pedidos',async()=>{
 const own=await request(server).get('/orders').auth(token,{type:'bearer'}).expect(200);assert.ok(own.body.data.length>=2);
 const first=own.body.data.find((row:{id:string})=>row.id===owned[0]);assert.equal(first.payment.isDemo,true);assert.equal(first.payment.totalCents,3030);
 assert.deepEqual(first.history.map((event:{status:string})=>event.status),['PENDING','ACCEPTED','PREPARING','READY','DELIVERED']);
 assert.ok(first.history.every((event:{occurredAt:string})=>Number.isFinite(Date.parse(event.occurredAt))));assert.equal(first.kitchen.received,true);
 for(const field of ['clientGrantId','idempotencyKey','requestHash','token'])assert.ok(!(field in first));
 await request(server).get('/orders').expect(401);await request(server).get('/orders').auth(token,{type:'bearer'}).query({tableId:table}).expect(400);
 const page=await request(server).get('/orders?limit=1').auth(token,{type:'bearer'}).expect(200);
 const next=await request(server).get('/orders?limit=1&after='+page.body.next).auth(token,{type:'bearer'}).expect(200);assert.notEqual(next.body.data[0].id,page.body.data[0].id);
 const q=await request(server).post('/orders/quote').auth(otherToken,{type:'bearer'}).send(body()).expect(201);
 const c=await request(server).post('/orders/checkouts').auth(otherToken,{type:'bearer'}).set('Idempotency-Key',randomUUID()).send({...body(),quoteHash:q.body.quoteHash,method:'DEMO_DIGITAL'}).expect(201);
 const other=await request(server).post(`/orders/checkouts/${c.body.checkout.id}/demo-pay`).auth(otherToken,{type:'bearer'}).expect(200);owned.push(other.body.order.id as string);
 await request(server).get('/orders/'+owned[0]+'/tracking').auth(otherToken,{type:'bearer'}).expect(404);
 await request(server).get('/orders/'+other.body.order.id+'/tracking').auth(token,{type:'bearer'}).expect(404);
 const ownAgain=await request(server).get('/orders').auth(token,{type:'bearer'}).expect(200);assert.ok(!ownAgain.body.data.some((row:{id:string})=>row.id===other.body.order.id));
 const otherList=await request(server).get('/orders').auth(otherToken,{type:'bearer'}).expect(200);assert.deepEqual(otherList.body.data.map((row:{id:string})=>row.id),[other.body.order.id]);
 const source='Bearer '+'n'.repeat(48);
 await request(server).post('/internal/customer/authorize').send({token,orderId:owned[0]}).expect(401);
 await request(server).post('/internal/customer/authorize').set('Authorization',source).send({token:otherToken,orderId:owned[0]}).expect(404);
 await request(server).post('/internal/customer/authorize').set('Authorization',source).send({token,orderId:owned[0]}).expect(201);
 await request(server).get(`/internal/customer/orders/${owned[0]}/audience`).auth('s'.repeat(48),{type:'bearer'}).expect(401);
 revoked=true;await request(server).get('/orders').auth(token,{type:'bearer'}).expect(401);revoked=false;
});
it('cancelar queda en historial y outbox sin inventar transiciones intermedias',async()=>{
 const q=await quote().expect(201);const created=await post({...body(),quoteHash:q.body.quoteHash}).expect(200);const id=created.body.order.id as string;owned.push(id);
 await request(server).patch('/admin/orders/'+id+'/status').auth('m'.repeat(64),{type:'bearer'}).send({status:'CANCELLED'}).expect(200);
 const snapshot=await request(server).get('/orders/'+id+'/tracking').auth(token,{type:'bearer'}).expect(200);
 assert.equal(snapshot.body.status,'CANCELLED');assert.deepEqual(snapshot.body.history.map((event:{status:string})=>event.status),['PENDING','CANCELLED']);
 assert.equal(await db.outboxEvent.count({where:{orderId:id,type:'order.tracking.changed'}}),2);
});
const cash=(id:string,receivedCents=4000,credential='s'.repeat(48))=>request(server).post(`/internal/staff/checkouts/${id}/confirm-cash`).auth(credential,{type:'bearer'}).send({receivedCents});
it('efectivo pendiente no crea pedido ni evento y solo el mozo confirma con vuelto exacto',async()=>{
 const initialOrders=await db.order.count();const initialEvents=await db.outboxEvent.count({where:{type:'order.created'}});
 const response=await checkout();const id=response.body.checkout.id as string;
 assert.equal(response.body.order,null);assert.equal(response.body.checkout.totalCents,3030);
 assert.equal(await db.order.count(),initialOrders);assert.equal(await db.outboxEvent.count({where:{type:'order.created'}}),initialEvents);
 await request(server).post(`/orders/checkouts/${id}/demo-pay`).auth(token,{type:'bearer'}).expect(409);
 await request(server).get(`/orders/checkouts/${id}`).auth(otherToken,{type:'bearer'}).expect(404);
 await request(server).post(`/orders/checkouts/${id}/cancel`).auth(otherToken,{type:'bearer'}).expect(404);
 await cash(id,4000,'k'.repeat(48)).expect(401);await cash(id,4000,token).expect(401);
 await cash(id,3000).expect(400);await cash(id,4000.1).expect(400);
 const paid=await cash(id).expect(200);owned.push(paid.body.order.id as string);
 assert.equal(paid.body.checkout.receivedCents,4000);assert.equal(paid.body.checkout.changeCents,970);assert.equal(paid.body.checkout.status,'PAID');
 const replay=await cash(id,5000).expect(200);assert.equal(replay.body.replayed,true);assert.equal(replay.body.order.id,paid.body.order.id);assert.equal(replay.body.checkout.receivedCents,4000);
 assert.equal(await db.outboxEvent.count({where:{orderId:paid.body.order.id as string,type:'order.created'}}),1);
});
it('no cobra productos agotados, precios cambiados o visitas cerradas y conserva el intento',async()=>{
 const response=await checkout();const id=response.body.checkout.id as string;
 available=false;await cash(id).expect(409);available=true;
 price='11.00';await cash(id).expect(409);price='10.10';
 open=false;await cash(id).expect(401);open=true;
 assert.equal((await db.checkout.findUniqueOrThrow({where:{id}})).status,'PENDING');
 await request(server).post(`/orders/checkouts/${id}/cancel`).auth(token,{type:'bearer'}).expect(200);
 assert.equal((await db.checkout.findUniqueOrThrow({where:{id}})).status,'CANCELLED');await cash(id).expect(409);
});
it('el pago digital queda restringido al cliente dueño y la expiración impide crear pedidos',async()=>{
 const response=await checkout('DEMO_DIGITAL');const id=response.body.checkout.id as string;
 await request(server).post(`/orders/checkouts/${id}/demo-pay`).auth(otherToken,{type:'bearer'}).expect(404);
 await cash(id).expect(409);
 await db.checkout.update({where:{id},data:{expiresAt:new Date(0)}});
 const expired=await request(server).get(`/orders/checkouts/${id}`).auth(token,{type:'bearer'}).expect(200);assert.equal(expired.body.checkout.status,'EXPIRED');
 await request(server).post(`/orders/checkouts/${id}/demo-pay`).auth(token,{type:'bearer'}).expect(409);
 assert.equal((await db.checkout.findUniqueOrThrow({where:{id}})).orderId,null);
});
it('cancelar concurrentemente con confirmar efectivo produce un único resultado persistido',async()=>{
 const response=await checkout();const id=response.body.checkout.id as string;
 const [cancelled,paid]=await Promise.all([request(server).post(`/orders/checkouts/${id}/cancel`).auth(token,{type:'bearer'}),cash(id)]);
 assert.equal(cancelled.status,200);assert.ok([200,409].includes(paid.status));
 const saved=await db.checkout.findUniqueOrThrow({where:{id}});
 if(saved.status==='PAID'){assert.ok(saved.orderId);owned.push(saved.orderId);assert.equal(await db.outboxEvent.count({where:{orderId:saved.orderId,type:'order.created'}}),1);}
 else{assert.equal(saved.status,'CANCELLED');assert.equal(saved.orderId,null);}
});
it('pago digital emite boleta atomica con DNI, reintentos y PDF privado',async()=>{
 const q=await quote().expect(201),key=randomUUID();
 const created=await request(server).post('/orders/checkouts').auth(token,{type:'bearer'}).set('Idempotency-Key',key).send({...body(),quoteHash:q.body.quoteHash,method:'DEMO_DIGITAL',receipt:{kind:'BOLETA',name:'Cliente automatico',dni:'12345678'}}).expect(201);
 const id=created.body.checkout.id as string;
 const replies=await Promise.all([request(server).post('/orders/checkouts/'+id+'/demo-pay').auth(token,{type:'bearer'}),request(server).post('/orders/checkouts/'+id+'/demo-pay').auth(token,{type:'bearer'})]);
 assert.ok(replies.every(r=>r.status===200));const orderId=replies[0]!.body.order.id as string;owned.push(orderId);
 const docs=await db.documentPayment.findMany({where:{checkoutId:id},include:{document:true}});assert.equal(docs.length,1);assert.equal(docs[0]!.document.totalCents,3030n);assert.equal((docs[0]!.document.snapshot as any).receiver.dni,'12345678');
 const visible=await request(server).get('/orders/'+orderId+'/documents').auth(token,{type:'bearer'}).expect(200);assert.equal(visible.body.data[0].id,docs[0]!.documentId);
 await request(server).get('/documents/'+docs[0]!.documentId).auth(otherToken,{type:'bearer'}).expect(404);
 await request(server).get('/documents/'+docs[0]!.documentId+'/pdf?format=80MM').auth(token,{type:'bearer'}).expect('Content-Type',/pdf/).expect(200);
});
it('fallo al emitir revierte pago, pedido, boleta y outbox; reintento conserva una boleta',async()=>{
 const q=await quote().expect(201),key=randomUUID();const c=await request(server).post('/orders/checkouts').auth(token,{type:'bearer'}).set('Idempotency-Key',key).send({...body(),quoteHash:q.body.quoteHash,method:'DEMO_DIGITAL'}).expect(201);
 const billing=app.get(BillingService),original=billing.issuePayment;
 billing.issuePayment=async(...args:Parameters<BillingService['issuePayment']>)=>{await original.apply(billing,args);throw Error('Fallo de prueba despues de emitir');};
 try{await request(server).post('/orders/checkouts/'+c.body.checkout.id+'/demo-pay').auth(token,{type:'bearer'}).expect(500);}finally{billing.issuePayment=original;}
 assert.equal((await db.checkout.findUniqueOrThrow({where:{id:c.body.checkout.id}})).status,'PENDING');assert.equal(await db.order.count({where:{clientGrantId:grant,idempotencyKey:key}}),0);assert.equal(await db.documentPayment.count({where:{checkoutId:c.body.checkout.id}}),0);
 const retry=await request(server).post('/orders/checkouts/'+c.body.checkout.id+'/demo-pay').auth(token,{type:'bearer'}).expect(200);owned.push(retry.body.order.id);assert.equal(await db.documentPayment.count({where:{checkoutId:c.body.checkout.id}}),1);
});

it('Yape, Plin y tarjeta conservan el método, con un pedido y comprobante por pago', async () => {
  for (const method of ['YAPE','PLIN','CARD']) {
    const initial = await checkout(method);
    assert.equal(initial.body.checkout.method,method);
    assert.equal(initial.body.order,null);
    const path = '/orders/checkouts/'+initial.body.checkout.id+'/demo-pay';
    await request(server).post(path).auth(otherToken,{type:'bearer'}).expect(404);
    const [first, second] = await Promise.all([
      request(server).post(path).auth(token,{type:'bearer'}).expect(200),
      request(server).post(path).auth(token,{type:'bearer'}).expect(200)
    ]);
    const orderId=first.body.order.id as string;
    owned.push(orderId);
    assert.equal(first.body.checkout.method,method);
    assert.equal(first.body.checkout.isDemo,true);
    assert.equal(second.body.order.id,orderId);
    assert.equal(await db.outboxEvent.count({where:{orderId,type:'order.created'}}),1);
    const payments=await db.documentPayment.findMany({where:{checkoutId:initial.body.checkout.id},include:{document:true}});
    assert.equal(payments.length,1);
    const snapshot=payments[0]!.document.snapshot as {payments:{method:string}[]};
    assert.equal(snapshot.payments[0]?.method,method);
    const tracking=await request(server).get('/orders/'+orderId+'/tracking').auth(token,{type:'bearer'}).expect(200);
    assert.equal(tracking.body.payment.method,method);
  }
});

it('reserva porciones, libera una cancelación y descuenta una sola vez al agotar el stock',async()=>{
 const billingKey='i'.repeat(48);
 const lookup=(credential=billingKey)=>request(server).post('/internal/inventory/lookup').auth(credential,{type:'bearer'}).send({ids:[product]});
 const set=(quantity:number,version:number)=>request(server).patch('/internal/inventory/'+product).auth(billingKey,{type:'bearer'}).send({quantity,version});
 const prepared=(quantity:number)=>({...body(),items:[{productId:product,quantity}]});
 const currentQuote=(payload:object,credential=token)=>request(server).post('/orders/quote').auth(credential,{type:'bearer'}).send(payload);
 const start=(payload:object,hash:string,credential=token)=>request(server).post('/orders/checkouts').auth(credential,{type:'bearer'}).set('Idempotency-Key',randomUUID()).send({...payload,quoteHash:hash,method:'YAPE'});
 // Finish pending fixtures from earlier scenarios before verifying precise stock totals.
 await db.checkout.updateMany({where:{clientGrantId:{in:[grant,otherGrant]},status:'PENDING'},data:{status:'CANCELLED'}});
 try{
  await lookup(token).expect(401);
  const updated=await set(5,0).expect(200);
  const first=await currentQuote(prepared(3)).expect(201);
  const second=await currentQuote(prepared(3),otherToken).expect(201);
  const outcomes=await Promise.all([start(prepared(3),first.body.quoteHash),start(prepared(3),second.body.quoteHash,otherToken)]);
  assert.deepEqual(outcomes.map(row=>row.status).sort(),[201,409]);
  const winner=outcomes[0]!.status===201?0:1;
  const held=outcomes[winner]!.body.checkout.id as string;
  const reserved=(await lookup().expect(201)).body[0];
  assert.equal(reserved.reserved,3);
  assert.equal(reserved.availableQuantity,2);
  await set(2,updated.body.version).expect(400);
  await request(server).post('/orders/checkouts/'+held+'/cancel').auth(winner===0?token:otherToken,{type:'bearer'}).expect(200);
  const full=await currentQuote(prepared(5)).expect(201);
  const waiting=await start(prepared(5),full.body.quoteHash).expect(201);
  assert.equal((await lookup().expect(201)).body[0].availableQuantity,0);
  const payPath='/orders/checkouts/'+waiting.body.checkout.id+'/demo-pay';
  const [paid,replay]=await Promise.all([1,2].map(()=>request(server).post(payPath).auth(token,{type:'bearer'}).expect(200)));
  owned.push(paid!.body.order.id);
  assert.equal(paid!.body.order.id,replay!.body.order.id);
  const exhausted=(await lookup().expect(201)).body[0];
  assert.equal(exhausted.quantity,0);
  assert.equal(exhausted.reserved,0);
  assert.equal((await currentQuote(prepared(1)).expect(409)).body.code,'PRODUCT_OUT_OF_STOCK');
  await set(10,updated.body.version).expect(409);
  await set(10,exhausted.version).expect(200);
  await currentQuote(prepared(1)).expect(201);
 }finally{
  await db.productStock.deleteMany({where:{productId:product}});
 }
});

it('el cierre comprueba pagos y serializa nuevas selecciones con el bloqueo de visita',async()=>{
 const closing=`/internal/staff/tables/${table}/sessions/${session}/close-check`;
 await request(server).post(closing).expect(401);
 await db.order.updateMany({where:{id:{in:owned}},data:{status:'DELIVERED'}});
 const waiting=await checkout();
 await request(server).post(closing).auth('s'.repeat(48),{type:'bearer'}).expect(409);
 await request(server).post(`/orders/checkouts/${waiting.body.checkout.id}/cancel`).auth(token,{type:'bearer'}).expect(200);
 // Finish only this suite's fixtures in the exclusive test database.
 await db.order.updateMany({where:{id:{in:owned}},data:{status:'DELIVERED'}});
 await db.checkout.updateMany({where:{clientGrantId:grant,status:'PENDING'},data:{status:'CANCELLED'}});
 const q=await quote().expect(201);
 const [closed,created]=await Promise.all([
   request(server).post(closing).auth('s'.repeat(48),{type:'bearer'}),
   request(server).post('/orders/checkouts').auth(token,{type:'bearer'}).set('Idempotency-Key',randomUUID()).send({...body(),quoteHash:q.body.quoteHash,method:'CASH'}),
 ]);
 assert.ok(closed.status===200&&created.status===409||closed.status===409&&created.status===201);
 if(created.status===201){await request(server).post(`/orders/checkouts/${created.body.checkout.id}/cancel`).auth(token,{type:'bearer'}).expect(200);await request(server).post(closing).auth('s'.repeat(48),{type:'bearer'}).expect(200);}
 await request(server).post('/orders/checkouts').auth(token,{type:'bearer'}).set('Idempotency-Key',randomUUID()).send({...body(),quoteHash:q.body.quoteHash,method:'CASH'}).expect(409);
});
