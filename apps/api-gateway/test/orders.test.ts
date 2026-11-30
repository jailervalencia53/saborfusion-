import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer,type Server } from 'node:http';
import { before,after,it } from 'node:test';
import { type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../src/configure-app';
import { OrderProxyController,AdminOrderProxyController,OrderHttpService } from '../src/orders/order.controller';
let app:INestApplication;let server:Server;let upstream:Server;let status=200;let received:{path?:string;auth?:string;key?:string;body?:unknown}={};
const id=randomUUID(),key=randomUUID(),auth='Bearer '+'a'.repeat(64);
before(async()=>{upstream=createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=String(chunk);received={path:req.url,auth:req.headers.authorization,key:req.headers['idempotency-key'] as string|undefined,body:raw?JSON.parse(raw) as unknown:undefined};res.statusCode=status;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(status===200?{id}:{message:'denied'}));});await new Promise<void>(resolve=>upstream.listen(0,'127.0.0.1',resolve));const address=upstream.address();assert.ok(address&&typeof address!=='string');const module=await Test.createTestingModule({controllers:[OrderProxyController,AdminOrderProxyController],providers:[OrderHttpService,{provide:ConfigService,useValue:new ConfigService({ORDER_SERVICE_URL:`http://127.0.0.1:${address.port}`,CORS_ORIGINS:''})}]}).compile();app=module.createNestApplication();configureApp(app);await app.init();server=app.getHttpServer() as Server;});
after(async()=>{await app.close();upstream.closeAllConnections();await new Promise<void>(resolve=>upstream.close(()=>resolve()));});
it('lista privada y detalle de seguimiento conservan Bearer y rechazan filtros de otro cliente',async()=>{
 await request(server).get('/api/orders').expect(401);
 await request(server).get('/api/orders?limit=10&after='+id).set('Authorization',auth).expect(200).expect('Cache-Control','no-store');assert.equal(received.path,'/orders?limit=10&after='+id);assert.equal(received.auth,auth);
 await request(server).get('/api/orders?tableId='+id).set('Authorization',auth).expect(400);
 await request(server).get('/api/orders?clientGrantId='+id).set('Authorization',auth).expect(400);
 await request(server).get('/api/orders?limit=101').set('Authorization',auth).expect(400);
});
it('detalle de seguimiento valida UUID y no publica la autorización interna',async()=>{
 await request(server).get(`/api/orders/${id}/tracking`).expect(401);await request(server).get('/api/orders/wrong/tracking').set('Authorization',auth).expect(400);
 await request(server).get(`/api/orders/${id}/tracking`).set('Authorization',auth).expect(200);assert.equal(received.path,`/orders/${id}/tracking`);
 await request(server).post('/api/internal/customer/authorize').set('Authorization',auth).send({}).expect(404);
});
it('pagos reenvían únicamente al propietario de pedidos con Bearer e idempotencia',async()=>{
 await request(server).post('/api/orders/checkouts').set('Authorization',auth).set('Idempotency-Key',key).send({method:'CASH'}).expect(201).expect('Cache-Control','no-store');
 assert.deepEqual(received,{path:'/orders/checkouts',auth,key,body:{method:'CASH'}});
 await request(server).get(`/api/orders/checkouts/${id}`).set('Authorization',auth).expect(200);assert.equal(received.path,`/orders/checkouts/${id}`);
 for(const action of ['demo-pay','cancel']){await request(server).post(`/api/orders/checkouts/${id}/${action}`).set('Authorization',auth).expect(201);assert.equal(received.path,`/orders/checkouts/${id}/${action}`);}
});
it('las rutas de pago rechazan credenciales ausentes, UUID y claves de reintento inválidos',async()=>{
 await request(server).post('/api/orders/checkouts').set('Idempotency-Key',key).send({}).expect(401);
 await request(server).post('/api/orders/checkouts').set('Authorization',auth).send({}).expect(400);
 await request(server).post('/api/orders/checkouts/wrong/demo-pay').set('Authorization',auth).expect(400);
 await request(server).get(`/api/orders/checkouts/${id}`).expect(401);
});
it('reenvía autorización, cuerpo y clave de idempotencia sin reemplazarla',async()=>{await request(server).post('/api/orders').set('Authorization',auth).set('Idempotency-Key',key).send({items:[]}).expect(201).expect('Cache-Control','no-store');assert.deepEqual(received,{path:'/orders',auth,key,body:{items:[]}});await request(server).post('/api/orders/quote').set('Authorization',auth).send({items:[]}).expect(201);assert.equal(received.path,'/orders/quote');});
it('rechaza escrituras y lecturas sin credencial o identificador válido',async()=>{await request(server).get('/api/orders/'+id).expect(401);await request(server).get('/api/orders/wrong').set('Authorization',auth).expect(400);await request(server).post('/api/orders').set('Authorization',auth).send({}).expect(400);});
it('conserva errores del servicio y protege la ruta administrativa',async()=>{status=404;await request(server).get('/api/orders/'+id).set('Authorization',auth).expect(404);status=401;await request(server).patch('/api/admin/orders/'+id+'/status').set('Authorization',auth).send({status:'ACCEPTED'}).expect(401);status=200;await request(server).patch('/api/admin/orders/'+id+'/status').set('Authorization',auth).send({status:'ACCEPTED'}).expect(200);assert.equal(received.path,`/admin/orders/${id}/status`);});
