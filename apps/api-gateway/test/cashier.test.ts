import 'reflect-metadata';
import {after,before,it} from 'node:test';import assert from 'node:assert/strict';import {createServer,type Server} from 'node:http';
import {Test} from '@nestjs/testing';import {ConfigService} from '@nestjs/config';import type {INestApplication} from '@nestjs/common';import request from 'supertest';
import {CashierHttp,CashierProxy} from '../src/staff/cashier.controller';import {configureApp} from '../src/configure-app';
const token='a'.repeat(64),id='09502f26-7eb7-4ba0-b4cc-bd1898df12e3';let app:INestApplication,source:Server;let forwarded='';
before(async()=>{
 source=createServer((req,res)=>{forwarded=req.headers.authorization??'';if(forwarded!=='Bearer '+token){res.statusCode=401;res.setHeader('Content-Type','application/json');res.end('{"message":"Acceso de caja inválido"}');return;}if(req.url?.endsWith('/pdf?format=A4')){res.setHeader('Content-Type','application/pdf');res.end('%PDF-1.4 demo');return;}res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true,path:req.url}));});
 await new Promise<void>(resolve=>source.listen(0,'127.0.0.1',resolve));const address=source.address();assert.ok(address&&typeof address==='object');
 const module=await Test.createTestingModule({controllers:[CashierProxy],providers:[CashierHttp,{provide:ConfigService,useValue:new ConfigService({CORS_ORIGINS:'http://localhost:5173',CASHIER_SERVICE_URL:'http://127.0.0.1:'+address.port})}]}).compile();
 app=module.createNestApplication();configureApp(app);await app.init();
});
after(async()=>{await app.close();source.closeAllConnections();await new Promise<void>(r=>source.close(()=>r()));});
it('caja bloquea acceso público, tokens ajenos y acciones sin clave de reintento',async()=>{
 await request(app.getHttpServer()).get('/api/cashier/snapshot').expect(401);
 await request(app.getHttpServer()).get('/api/cashier/snapshot').auth('waiter-token',{type:'bearer'}).expect(401);
 await request(app.getHttpServer()).post(`/api/cashier/checkouts/${id}/settle`).auth(token,{type:'bearer'}).send({method:'CASH',receivedCents:1000}).expect(400);
 await request(app.getHttpServer()).post('/api/cashier/auth/session').send({key:'x'.repeat(48)}).expect(404);
});
it('conserva sesión, ruta, idempotencia y PDF autorizado sin exponer claves internas',async()=>{
 const result=await request(app.getHttpServer()).post(`/api/cashier/parts/${id}/settle`).auth(token,{type:'bearer'}).set('Idempotency-Key',id).send({method:'CASH',receivedCents:1000}).expect(201);
 assert.equal(result.body.path,`/cashier/parts/${id}/settle`);assert.equal(forwarded,'Bearer '+token);
 await request(app.getHttpServer()).get(`/api/cashier/documents/${id}/pdf?format=A4`).auth(token,{type:'bearer'}).expect(200).expect('Content-Type',/application\/pdf/).expect('Cache-Control','no-store');
});
