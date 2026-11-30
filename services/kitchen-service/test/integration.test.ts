import 'reflect-metadata';
import assert from 'node:assert/strict';
import { before,after,it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createServer,type Server } from 'node:http';
import { type INestApplication,ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import * as amqp from 'amqplib';
import { io,type Socket } from 'socket.io-client';
import { PrismaService } from '../src/prisma.service';
import { TicketsService } from '../src/tickets.service';
import { ConsumerService } from '../src/consumer.service';
import { ReceiptPublisher } from '../src/customer-receipts';
import type { OrderSnapshot } from '../src/contracts';
it('recepción privada confirma el ticket y conserva fechas desconocidas de pedidos anteriores',async()=>{
 const order=fixture();await tickets.persist(order);await tickets.persist(order);
 assert.equal(await db.receiptOutbox.count({where:{orderId:order.id}}),1);
 const ticket=await db.kitchenTicket.findUniqueOrThrow({where:{id:order.id}});assert.ok(ticket.receivedAt);
 const path='/internal/tracking/receipts';await request(server).post(path).send({orderIds:[order.id]}).expect(401);
 await request(server).post(path).auth(internal,{type:'bearer'}).send({orderIds:[order.id]}).expect(401);
 const result=await request(server).post(path).auth('r'.repeat(48),{type:'bearer'}).send({orderIds:[order.id]}).expect(201);assert.equal(result.body.data[0].receivedAt,ticket.receivedAt.toISOString());
 await request(server).post(path).auth('r'.repeat(48),{type:'bearer'}).send({orderIds:['forged']}).expect(400);
 const legacy=fixture();await db.kitchenTicket.create({data:{id:legacy.id,tableNumber:2,fulfillment:'DINE_IN',status:'PENDING',orderStatus:'PENDING',orderVersion:0,notes:'',items:[],orderedAt:new Date(),receivedAt:null}});await tickets.persist(legacy);
 assert.equal((await db.kitchenTicket.findUniqueOrThrow({where:{id:legacy.id}})).receivedAt,null);assert.equal(await db.receiptOutbox.count({where:{orderId:legacy.id}}),0);
});
it('outbox de recepción conserva fallos y marca publicado solo tras confirmación',async()=>{
 const row=await db.receiptOutbox.findFirstOrThrow({where:{orderId:{in:[...orders.keys()]}},orderBy:{occurredAt:'asc'}});const publisher=app.get(ReceiptPublisher);
 publisher.publish=async()=>{throw Error('Broker unavailable');};await publisher.tick();const failed=await db.receiptOutbox.findUniqueOrThrow({where:{id:row.id}});assert.equal(failed.publishedAt,null);assert.equal(failed.attempts,1);
 let published=false;publisher.publish=async()=>{published=true;};await db.receiptOutbox.update({where:{id:row.id},data:{nextAttemptAt:new Date(0)}});await publisher.tick();assert.equal(published,true);assert.ok((await db.receiptOutbox.findUniqueOrThrow({where:{id:row.id}})).publishedAt);
});
const prefix='test.kitchen.'+randomUUID(),key='s'.repeat(48),internal='i'.repeat(48);let app:INestApplication;let upstream:Server;let server:Server;let db:PrismaService;let tickets:TicketsService;let consumer:ConsumerService;let connection:amqp.ChannelModel;let channel:amqp.ConfirmChannel;let url:string;let staff:string;let offline=false;
const openSessions = new Set<string>();
const tableKey = 't'.repeat(48);
const orders=new Map<string,OrderSnapshot>();const eventIds:string[]=[];
function fixture(status:OrderSnapshot['status']='PENDING'){const order:OrderSnapshot={id:randomUUID(),tableNumber:2,fulfillment:'DINE_IN',status,version:0,notes:'Nota general',items:[{productId:randomUUID(),name:'Ají de gallina',quantity:2,notes:'Poco picante'}],createdAt:new Date().toISOString()};orders.set(order.id,order);return order;}
function event(order:OrderSnapshot,id=randomUUID()){eventIds.push(id);return {eventId:id,type:'order.created',version:1,occurredAt:new Date().toISOString(),order};}
async function until(check:()=>Promise<boolean>,timeout=10000){const end=Date.now()+timeout;while(Date.now()<end){if(await check())return;await new Promise(resolve=>setTimeout(resolve,60));}throw new Error('Timed out waiting for integration result');}
async function publish(value:unknown){await new Promise<void>((resolve,reject)=>channel.publish(prefix,'order.created',Buffer.from(JSON.stringify(value)),{persistent:true},error=>error?reject(error):resolve()));}
function socket(token=staff,origin='http://localhost:5174'){return io(url,{path:'/kitchen/socket.io',transports:['websocket'],auth:{token},extraHeaders:{Origin:origin},reconnection:false,autoConnect:false});}
before(async()=>{
 if(!process.env.KITCHEN_DATABASE_URL||!new URL(process.env.KITCHEN_DATABASE_URL).pathname.endsWith('_test'))throw new Error('Require kitchen _test database');
 upstream=createServer(async(req,res)=>{res.setHeader('Content-Type','application/json');if(req.url === '/internal/staff/tables') {
  if (req.headers.authorization !== 'Bearer '+tableKey) {res.statusCode=401;res.end('{}');return;}
  res.end(JSON.stringify({data:[...openSessions].map(id=>({session:{id}}))})); return;
 }
 if(req.headers.authorization!=='Bearer '+internal){res.statusCode=401;res.end('{}');return;}if(offline){res.statusCode=503;res.end('{}');return;}const path=new URL(req.url!,'http://local').pathname;const id=path.split('/')[4];if(!id){res.end(JSON.stringify({data:[...orders.values()],next:null}));return;}const order=orders.get(id);if(!order){res.statusCode=404;res.end('{}');return;}
  if(req.method==='PATCH'){let raw='';for await(const chunk of req)raw+=String(chunk);const body=JSON.parse(raw) as {status:OrderSnapshot['status'];expectedVersion:number};if(order.status!==body.status){if(order.version!==body.expectedVersion||!(body.status==='PREPARING'?['PENDING','ACCEPTED']:['PREPARING']).includes(order.status)){res.statusCode=409;res.end(JSON.stringify({current:order}));return;}order.status=body.status;order.version++;}}res.end(JSON.stringify(order));});await new Promise<void>(resolve=>upstream.listen(0,'127.0.0.1',resolve));const address=upstream.address();assert.ok(address&&typeof address!=='string');
 Object.assign(process.env,{NODE_ENV:'test',KITCHEN_RECEIPT_OUTBOX_ENABLED:'false',KITCHEN_TRACKING_SERVICE_KEY:'r'.repeat(48),ORDER_SERVICE_URL:`http://127.0.0.1:${address.port}`,ORDER_KITCHEN_SERVICE_KEY:internal,TABLE_SERVICE_URL:'http://127.0.0.1:'+address.port,TABLE_STAFF_SERVICE_KEY:tableKey,KITCHEN_STAFF_ACCESS_KEY:key,KITCHEN_ALLOWED_ORIGINS:'http://localhost:5174',KITCHEN_SYNC_INTERVAL_MS:'0',KITCHEN_CONSUMER_ENABLED:'true',KITCHEN_EXCHANGE:prefix,KITCHEN_SOURCE_QUEUE:prefix+'.source',KITCHEN_QUEUE_PREFIX:prefix,KITCHEN_MAX_RETRIES:'2',KITCHEN_RETRY_DELAY_MS:'50'});
 const {AppModule}=await import('../src/app.module.js');const module=await Test.createTestingModule({imports:[AppModule]}).compile();app=module.createNestApplication();app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.listen(0,'127.0.0.1');db=app.get(PrismaService);tickets=app.get(TicketsService);consumer=app.get(ConsumerService);server=app.getHttpServer() as Server;const local=server.address();assert.ok(local&&typeof local!=='string');url=`http://127.0.0.1:${local.port}`;
 const broker=new URL('amqp://localhost');broker.hostname=process.env.RABBITMQ_HOST||'127.0.0.1';broker.port=process.env.RABBITMQ_PORT||'5672';broker.username=process.env.RABBITMQ_USER!;broker.password=process.env.RABBITMQ_PASSWORD!;broker.pathname='/'+encodeURIComponent(process.env.RABBITMQ_VHOST||'saborfusion');connection=await amqp.connect(broker.toString());connection.on('error',()=>{});channel=await connection.createConfirmChannel();await until(async()=>consumer.connected);staff=(await request(server).post('/kitchen/auth/session').send({key}).expect(201)).body.token as string;
});
after(async()=>{await app?.close();if(channel){for(const suffix of ['.source','.retry','.dead'])await channel.deleteQueue(prefix+suffix);await channel.deleteExchange(prefix);await channel.deleteExchange(prefix+'.dead-exchange');}await connection?.close();try{if(db){/* App owns its pool; cleanup uses a fresh independent adapter. */const fresh=new PrismaService();await fresh.$connect();await fresh.inboxEvent.deleteMany({where:{id:{in:eventIds}}});await fresh.receiptOutbox.deleteMany({where:{orderId:{in:[...orders.keys()]}}});await fresh.kitchenTicket.deleteMany({where:{id:{in:[...orders.keys()]}}});await fresh.$disconnect();}}finally{upstream?.closeAllConnections();await new Promise<void>(resolve=>upstream?.close(()=>resolve()));}});
it('protege sincronización y comandos; valida DTO y salud de la base propia',async()=>{await request(server).get('/health').expect(200);await request(server).get('/kitchen/tickets').expect(401);await request(server).get('/kitchen/tickets').auth(key,{type:'bearer'}).expect(401);await request(server).post('/kitchen/auth/session').send({key:'x'.repeat(32)}).expect(401);await request(server).post('/kitchen/tickets/'+randomUUID()+'/start').auth(staff,{type:'bearer'}).send({expectedVersion:0,status:'READY'}).expect(400);const rows=await db.$queryRaw<{db:string;superuser:boolean}[]>`SELECT current_database() AS db,rolsuper AS superuser FROM pg_roles WHERE rolname=current_user`;assert.ok(rows[0]?.db.endsWith('_test'));assert.equal(rows[0]?.superuser,false);});
it('RabbitMQ entrega, persiste antes del ACK y deduplica mensajes y pedidos',async()=>{const order=fixture();const payload=event(order);await publish(payload);await until(async()=>await db.inboxEvent.count({where:{id:payload.eventId}})===1);await publish(payload);await publish(event(order));await until(async()=>await db.inboxEvent.count({where:{orderId:order.id}})===2);assert.equal(await db.kitchenTicket.count({where:{id:order.id}}),1);const ticket=await db.kitchenTicket.findUniqueOrThrow({where:{id:order.id}});assert.equal(ticket.notes,'Nota general');assert.deepEqual(ticket.items,order.items);});
it('reintenta fallos transitorios y agota intentos en DLQ sin descartar el original',async()=>{const order=fixture();offline=true;const payload=event(order);await publish(payload);await until(async()=>(await channel.checkQueue(prefix+'.dead')).messageCount>=1);const dead=await channel.get(prefix+'.dead',{noAck:false});assert.ok(dead);assert.equal((JSON.parse(dead.content.toString()) as {eventId:string}).eventId,payload.eventId);assert.equal(dead.properties.headers?.['x-kitchen-attempt'],3);channel.ack(dead);assert.equal(await db.inboxEvent.count({where:{id:payload.eventId}}),0);offline=false;await publish(payload);await until(async()=>await db.inboxEvent.count({where:{id:payload.eventId}})===1);});
it('un contrato inválido va a DLQ inmediatamente',async()=>{await publish({type:'bad'});await until(async()=>(await channel.checkQueue(prefix+'.dead')).messageCount>=1);const message=await channel.get(prefix+'.dead',{noAck:false});assert.ok(message);assert.equal(message.properties.headers?.['x-kitchen-attempt'],1);channel.ack(message);});
it('un fallo de persistencia revierte ticket e inbox y conserva el mensaje para recuperación',async()=>{
 const order=fixture();const payload=event(order);
 await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION fail_kitchen_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."orderId"='${order.id}'::uuid THEN RAISE EXCEPTION 'test inbox rollback'; END IF; RETURN NEW; END $$`);
 await db.$executeRawUnsafe('CREATE TRIGGER fail_kitchen_test BEFORE INSERT ON "InboxEvent" FOR EACH ROW EXECUTE FUNCTION fail_kitchen_test()');
 try{await publish(payload);await until(async()=>(await channel.checkQueue(prefix+'.dead')).messageCount>=1);const message=await channel.get(prefix+'.dead',{noAck:false});assert.ok(message);assert.equal((JSON.parse(message.content.toString()) as {eventId:string}).eventId,payload.eventId);channel.ack(message);assert.equal(await db.kitchenTicket.count({where:{id:order.id}}),0);assert.equal(await db.inboxEvent.count({where:{id:payload.eventId}}),0);}
 finally{await db.$executeRawUnsafe('DROP TRIGGER fail_kitchen_test ON "InboxEvent"');await db.$executeRawUnsafe('DROP FUNCTION fail_kitchen_test()');}
 await publish(payload);await until(async()=>await db.inboxEvent.count({where:{id:payload.eventId}})===1);assert.equal(await db.kitchenTicket.count({where:{id:order.id}}),1);
});
it('recupera al reconectar el consumidor y una nueva entrega no duplica',async()=>{const order=fixture();const payload=event(order);const active=consumer as unknown as {connection:amqp.ChannelModel};await active.connection.close();await publish(payload);await until(async()=>consumer.connected&&await db.inboxEvent.count({where:{id:payload.eventId}})===1);await publish(payload);assert.equal(await db.kitchenTicket.count({where:{id:order.id}}),1);});
it('sincronización inicial respeta estados actuales y evita regresiones por eventos antiguos',async()=>{const ready=fixture('READY');ready.version=3;await tickets.reconcile();const stale={...ready,status:'PENDING' as const,version:0};await tickets.persist(stale);assert.equal((await db.kitchenTicket.findUniqueOrThrow({where:{id:ready.id}})).status,'READY');ready.status='CANCELLED';ready.version++;const list=await request(server).get('/kitchen/tickets').auth(staff,{type:'bearer'}).expect(200);assert.ok(!(list.body.data as {id:string}[]).some(row=>row.id===ready.id));assert.equal((await db.kitchenTicket.findUniqueOrThrow({where:{id:ready.id}})).active,false);});
it('Socket.IO autentica origen y personal, notifica y recupera tickets tras reconexión',async()=>{for(const [credential,origin] of [['bad','http://localhost:5174'],[staff,'http://evil.test']]){const bad=socket(credential,origin);await new Promise<void>((resolve,reject)=>{bad.on('connect_error',()=>{bad.disconnect();resolve();});bad.on('connect',()=>{bad.disconnect();reject(new Error('Unauthorized socket connected'));});bad.connect();});}
 const live=socket();await new Promise<void>(resolve=>{live.once('connect',()=>resolve());live.connect();});const created=fixture();const notification=new Promise<void>(resolve=>live.on('kitchen.changed',(value:{orderId:string})=>{if(value.orderId===created.id)resolve();}));await publish(event(created));await notification;live.disconnect();const missed=fixture();await publish(event(missed));await until(async()=>await db.kitchenTicket.count({where:{id:missed.id}})===1);const list=await request(server).get('/kitchen/tickets').auth(staff,{type:'bearer'}).expect(200);assert.ok((list.body.data as {id:string}[]).some(row=>row.id===missed.id));
});
it('iniciar y listo se confirman en la fuente; versiones obsoletas no revierten estados',async()=>{const order=fixture();await tickets.reconcile();await request(server).post(`/kitchen/tickets/${order.id}/ready`).auth(staff,{type:'bearer'}).send({expectedVersion:0}).expect(409);await request(server).post(`/kitchen/tickets/${order.id}/start`).auth(staff,{type:'bearer'}).send({expectedVersion:0}).expect(200);assert.equal(order.status,'PREPARING');await request(server).post(`/kitchen/tickets/${order.id}/ready`).auth(staff,{type:'bearer'}).send({expectedVersion:0}).expect(409);await request(server).post(`/kitchen/tickets/${order.id}/ready`).auth(staff,{type:'bearer'}).send({expectedVersion:1}).expect(200);assert.equal(order.status,'READY');assert.equal((await db.kitchenTicket.findUniqueOrThrow({where:{id:order.id}})).status,'READY');});
it('retira el pedido al cerrar su sesion y conserva pendientes, pedidos para llevar e historial', async () => {
 const ready = fixture('READY'); ready.diningSessionId = randomUUID();
 const pending = fixture(); pending.diningSessionId = randomUUID();
 const takeaway = fixture(); takeaway.diningSessionId = ready.diningSessionId; takeaway.fulfillment = 'TAKEAWAY';
 openSessions.add(ready.diningSessionId);
 openSessions.add(pending.diningSessionId);
 const ids = async () => ((await request(server).get('/kitchen/tickets').auth(staff,{type:'bearer'}).expect(200)).body.data as {id:string}[]).map(ticket => ticket.id);
 assert.ok((await ids()).includes(ready.id));
 openSessions.delete(ready.diningSessionId);
 const reopened = fixture(); reopened.diningSessionId = randomUUID(); openSessions.add(reopened.diningSessionId);
 const visible = await ids();
 assert.ok(!visible.includes(ready.id));
 for (const order of [pending, takeaway, reopened]) assert.ok(visible.includes(order.id));
 assert.equal((await db.kitchenTicket.findUniqueOrThrow({where:{id:ready.id}})).orderStatus,'READY');
 await request(server).post('/kitchen/tickets/'+ready.id+'/ready').auth(staff,{type:'bearer'}).send({expectedVersion:0}).expect(409);
});
it('cerrar acceso revoca HTTP y desconecta sockets ya autenticados',async()=>{const live=socket();await new Promise<void>(resolve=>{live.once('connect',()=>resolve());live.connect();});const disconnected=new Promise<void>(resolve=>live.once('disconnect',()=>resolve()));await request(server).delete('/kitchen/auth/session').auth(staff,{type:'bearer'}).expect(204);await disconnected;await request(server).get('/kitchen/tickets').auth(staff,{type:'bearer'}).expect(401);live.disconnect();});
