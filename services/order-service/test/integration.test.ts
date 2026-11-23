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
let app:INestApplication;let db:PrismaService;let server:Server;let upstream:Server;
const token='a'.repeat(64),otherToken='b'.repeat(64),grant=randomUUID(),otherGrant=randomUUID(),session=randomUUID(),table=randomUUID(),product=randomUUID();
let price='10.10',available=true,open=true,revoked=false;let brokerFail=true;const published:string[]=[];const owned:string[]=[];
const body=()=>({fulfillment:'DINE_IN',items:[{productId:product,quantity:3,notes:'Sin sal'}]});
const quote=()=>request(server).post('/orders/quote').auth(token,{type:'bearer'}).send(body());
const post=(payload:object,key:string=randomUUID())=>request(server).post('/orders').auth(token,{type:'bearer'}).set('Idempotency-Key',key).send(payload);
before(async()=>{
  if(!process.env.ORDER_DATABASE_URL||!new URL(process.env.ORDER_DATABASE_URL).pathname.endsWith('_test'))throw new Error('Base de pruebas obligatoria');
  upstream=createServer(async(req,res)=>{
    res.setHeader('Content-Type','application/json');
    if(req.url?.startsWith('/products/')){res.statusCode=available?200:404;res.end(JSON.stringify({id:product,name:'Prueba',price,currency:'PEN',available}));return;}
    let raw='';for await(const chunk of req)raw+=String(chunk);const value=JSON.parse(raw) as {token:string;intent:string};
    if(req.headers.authorization!=='Bearer '+token||revoked||!['a'.repeat(64),'b'.repeat(64)].includes(value.token)||(!open&&value.intent==='CREATE')){res.statusCode=401;res.end('{}');return;}
    res.end(JSON.stringify({grantId:value.token===token?grant:otherGrant,diningSessionId:session,tableId:table,tableNumber:1,fulfillment:'DINE_IN',expiresAt:new Date(Date.now()+600000).toISOString()}));
  });await new Promise<void>(resolve=>upstream.listen(0,'127.0.0.1',resolve));const address=upstream.address();assert.ok(address&&typeof address!=='string');const url=`http://127.0.0.1:${address.port}`;
  Object.assign(process.env,{NODE_ENV:'test',MENU_SERVICE_URL:url,TABLE_SERVICE_URL:url,TABLE_ORDER_SERVICE_KEY:token,ORDER_OUTBOX_ENABLED:'false',RABBITMQ_USER:'test',RABBITMQ_PASSWORD:'test',ORDER_ADMIN_ENABLED:'true',ORDER_MANAGER_API_KEY:'m'.repeat(64),ORDER_PREPARER_API_KEY:'p'.repeat(64),ORDER_DELIVERY_API_KEY:'d'.repeat(64),ORDER_KITCHEN_SERVICE_KEY:'k'.repeat(48),ORDER_STAFF_SERVICE_KEY:'s'.repeat(48)});
  const {AppModule}=await import('../src/app.module.js');const module=await Test.createTestingModule({imports:[AppModule]}).compile();app=module.createNestApplication();app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();db=app.get(PrismaService);server=app.getHttpServer() as Server;
  app.get(OutboxService).publish=async(_payload,id)=>{if(brokerFail)throw new Error('offline');published.push(id);};
});
after(async()=>{try{if(db){await db.outboxEvent.deleteMany({where:{orderId:{in:owned}}});await db.orderItem.deleteMany({where:{orderId:{in:owned}}});await db.order.deleteMany({where:{id:{in:owned}}});}}finally{await app?.close();await new Promise<void>(resolve=>upstream?.close(()=>resolve()));}});
it('health y rol PostgreSQL exclusivo',async()=>{await request(server).get('/health').expect(200);const rows=await db.$queryRaw<{db:string}[]>`SELECT current_database() AS db`;assert.ok(rows[0]?.db.endsWith('_test'));});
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
 const responses=await Promise.all([post(payload,key),post(payload,key),post(payload,key)]);for(const response of responses)assert.equal(response.status,201);
 const id=responses[0]!.body.order.id as string;owned.push(id);assert.ok(responses.every(response=>response.body.order.id===id));
 const stored=await db.order.findUniqueOrThrow({where:{id},include:{items:true}});assert.equal(stored.totalCents,3030n);assert.equal(stored.items[0]?.unitPriceCents,1010n);assert.equal(stored.status,'PENDING');assert.equal(await db.outboxEvent.count({where:{orderId:id}}),1);
 await post({...payload,items:[{productId:product,quantity:2}]},key).expect(409);
 await request(server).get('/orders/'+id).auth(otherToken,{type:'bearer'}).expect(404);await request(server).get('/orders/'+id).expect(401);
 open=false;const replay=await post(payload,key).expect(201);assert.equal(replay.body.replayed,true);await request(server).get('/orders/'+id).auth(token,{type:'bearer'}).expect(200);open=true;
 revoked=true;await request(server).get('/orders/'+id).auth(token,{type:'bearer'}).expect(401);revoked=false;
 price='11.00';assert.equal((await db.order.findUniqueOrThrow({where:{id}})).totalCents,3030n);price='10.10';
});
it('outbox conserva evento con broker caído y publica al recuperar conexión',async()=>{
 const worker=app.get(OutboxService);await worker.tick();let row=await db.outboxEvent.findFirstOrThrow({where:{orderId:owned[0]!}});assert.equal(row.publishedAt,null);assert.equal(row.attempts,1);
 brokerFail=false;await db.outboxEvent.update({where:{id:row.id},data:{nextAttemptAt:new Date(0)}});await worker.tick();row=await db.outboxEvent.findUniqueOrThrow({where:{id:row.id}});assert.ok(row.publishedAt);assert.ok(published.includes(row.id));
});
it('transacciones revierten pedido si falla la escritura del evento',async()=>{
 const q=await quote().expect(201);const key=randomUUID();
 // Un trigger temporal en la base exclusiva fuerza un fallo después de crear Order/OrderItem.
 await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION fail_test_outbox() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test rollback'; END $$`);
 await db.$executeRawUnsafe(`CREATE TRIGGER fail_test_outbox BEFORE INSERT ON "OutboxEvent" FOR EACH ROW EXECUTE FUNCTION fail_test_outbox()`);
 try{await post({...body(),quoteHash:q.body.quoteHash},key).expect(500);assert.equal(await db.order.count({where:{idempotencyKey:key}}),0);}finally{await db.$executeRawUnsafe('DROP TRIGGER fail_test_outbox ON "OutboxEvent"');await db.$executeRawUnsafe('DROP FUNCTION fail_test_outbox()');}
});
it('protege cambios de estado por rol y restringe transiciones terminales',async()=>{
 const url='/admin/orders/'+owned[0]!+'/status';await request(server).patch(url).send({status:'ACCEPTED'}).expect(401);
 await request(server).patch(url).auth('d'.repeat(64),{type:'bearer'}).send({status:'ACCEPTED'}).expect(403);
 await request(server).patch(url).auth('p'.repeat(64),{type:'bearer'}).send({status:'READY'}).expect(409);
 for(const [status,key] of [['ACCEPTED','m'],['PREPARING','p'],['READY','p'],['DELIVERED','d']])await request(server).patch(url).auth(key!.repeat(64),{type:'bearer'}).send({status}).expect(200);
 await request(server).patch(url).auth('m'.repeat(64),{type:'bearer'}).send({status:'CANCELLED'}).expect(409);
});

it('contrato interno de cocina autentica, pagina y serializa cambios sin regresiones',async()=>{
 const q=await quote().expect(201);const created=await post({...body(),quoteHash:q.body.quoteHash}).expect(201);const id=created.body.order.id as string;owned.push(id);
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
