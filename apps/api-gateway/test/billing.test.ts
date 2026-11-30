import 'reflect-metadata';
import assert from 'node:assert/strict';
import { before,after,it } from 'node:test';
import { createServer,type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AdminStore } from '../src/admin/admin-security';
import { configureApp } from '../src/configure-app';
const {hashPassword}=require('@saborfusion/admin-security') as {hashPassword:(password:string)=>Promise<string>};
let app:INestApplication,server:Server,source:Server,cookie='',csrf='',lastPath='',lastAuth='',lastActor='',requests=0;
const id=randomUUID(),table=randomUUID(),visit=randomUUID(),token='a'.repeat(64),staff='s'.repeat(64),password=randomUUID()+'-secret',memory=new Map<string,string>(),previous={...process.env};
before(async()=>{
 source=createServer(async(req,res)=>{res.setHeader('Content-Type','application/json');if(req.url==='/staff/auth/session'){if(req.headers.authorization!=='Bearer '+staff){res.statusCode=401;res.end('{}');return;}res.end(JSON.stringify({id:'f'.repeat(64),role:'waiter',expiresAt:new Date(Date.now()+600000).toISOString()}));return;}
  requests++;lastPath=req.url||'';lastAuth=req.headers.authorization||'';lastActor=String(req.headers['x-billing-actor']||'');
  for await(const _chunk of req){/* No se registran datos del receptor. */}
  if(req.url?.includes('/pdf')){res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition','inline; filename="DEMO-BOLETA-00000001-A4.pdf"');res.end(Buffer.from('%PDF-1.3\n%%EOF'));return;}
  res.end(JSON.stringify({id,data:[],options:{isDemo:true}}));
 });await new Promise<void>(resolve=>source.listen(0,'127.0.0.1',resolve));const address=source.address();assert.ok(address&&typeof address==='object');
 Object.assign(process.env,{NODE_ENV:'test',ADMIN_USERNAME:'billing-test',ADMIN_PASSWORD_HASH:await hashPassword(password),ADMIN_ALLOWED_ORIGINS:'http://localhost:5173',ORDER_SERVICE_URL:'http://127.0.0.1:'+address.port,NOTIFICATION_SERVICE_URL:'http://127.0.0.1:'+address.port,BILLING_ADMIN_SERVICE_KEY:'A'.repeat(48),BILLING_STAFF_SERVICE_KEY:'W'.repeat(48)});
 const {AppModule}=await import('../src/app.module.js');const module=await Test.createTestingModule({imports:[AppModule]}).overrideProvider(AdminStore).useValue({get:async(key:string)=>memory.get(key)||null,set:async(key:string,value:string)=>{memory.set(key,value);},delete:async(key:string)=>{memory.delete(key);},limit:async()=>{}}).compile();app=module.createNestApplication();configureApp(app);await app.init();server=app.getHttpServer() as Server;
});
after(async()=>{await app?.close();source?.closeAllConnections();await new Promise<void>(resolve=>source?.close(()=>resolve()));for(const key of Object.keys(process.env))if(!(key in previous))delete process.env[key];Object.assign(process.env,previous);});
it('documentos del cliente exigen Bearer, UUID e idempotencia y no publican rutas internas',async()=>{
 await request(server).get('/api/documents/'+id).expect(401);await request(server).post('/api/orders/'+id+'/documents').auth(token,{type:'bearer'}).send({kind:'BOLETA'}).expect(400);
 await request(server).post('/api/orders/'+id+'/documents').auth(token,{type:'bearer'}).set('Idempotency-Key',randomUUID()).send({kind:'BOLETA'}).expect(201);assert.equal(lastAuth,'Bearer '+token);assert.equal(lastActor,'');
 await request(server).get('/api/internal/billing/admin/documents').expect(404);
});
it('PDF conserva autenticación, contenido binario y caché privada sin credenciales en URL',async()=>{
 const response=await request(server).get('/api/documents/'+id+'/pdf?format=80MM').auth(token,{type:'bearer'}).expect(200).expect('Content-Type',/application\/pdf/).expect('Cache-Control','no-store');assert.ok(response.body);assert.equal(lastPath,'/documents/'+id+'/pdf?format=80MM');assert.ok(!lastPath.includes(token));
});
it('mozo necesita sesión validada y el Gateway añade su identidad y clave de servicio, no las del navegador',async()=>{
 const path=`/api/staff/tables/${table}/visits/${visit}/prebill`;const prior=requests;await request(server).post(path).auth('bad',{type:'bearer'}).set('Idempotency-Key',randomUUID()).send({}).expect(401);assert.equal(requests,prior);
 await request(server).post(path).auth(staff,{type:'bearer'}).set('X-Billing-Actor','forged-admin').set('Idempotency-Key',randomUUID()).send({}).expect(201);assert.equal(lastAuth,'Bearer '+'W'.repeat(48));assert.equal(lastActor,'f'.repeat(64));
 await request(server).get('/api/admin/documents').auth(staff,{type:'bearer'}).expect(401);
});
it('administrador usa cookie y CSRF, añade su actor real y bloquea anulación ajena',async()=>{
 const login=await request(server).post('/api/admin/auth/login').set('Origin','http://localhost:5173').set('X-Admin-Request','1').send({username:'billing-test',password}).expect(201);cookie=(login.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;csrf=login.body.csrf as string;
 await request(server).get('/api/admin/documents?kind=BOLETA').set('Cookie',cookie).set('X-Billing-Actor','forged').expect(200);assert.equal(lastAuth,'Bearer '+'A'.repeat(48));assert.equal(lastActor,'billing-test');
 await request(server).post('/api/admin/documents/'+id+'/void').set('Cookie',cookie).set('Origin','http://localhost:5173').set('X-Admin-Request','1').send({reason:'Prueba controlada'}).expect(403);
 await request(server).post('/api/admin/documents/'+id+'/void').set('Cookie',cookie).set('Origin','http://localhost:5173').set('X-Admin-Request','1').set('X-CSRF-Token',csrf).send({reason:'Prueba controlada'}).expect(201);
});
it('cuenta compartida exige credencial, UUID e idempotencia; no acepta rutas internas',async()=>{
 await request(server).get('/api/account').expect(401);
 await request(server).get('/api/account').auth(token,{type:'bearer'}).expect(200);assert.equal(lastPath,'/account');assert.equal(lastActor,'');
 await request(server).post('/api/account/plans').auth(token,{type:'bearer'}).send({mode:'ALL'}).expect(400);
 await request(server).post('/api/account/parts/'+id+'/pay').auth(token,{type:'bearer'}).set('Idempotency-Key',randomUUID()).send({}).expect(201);assert.equal(lastPath,'/account/parts/'+id+'/pay');
 await request(server).post('/api/account/parts/'+id+'/confirm-cash').auth(token,{type:'bearer'}).set('Idempotency-Key',randomUUID()).send({}).expect(400);
 await request(server).get('/api/internal/accounts/admin').expect(404);
});
it('efectivo compartido valida sesión de mozo y no confía en el actor del navegador',async()=>{
 const path='/api/staff/account/parts/'+id+'/confirm-cash';await request(server).post(path).auth('invalid',{type:'bearer'}).set('Idempotency-Key',randomUUID()).send({}).expect(401);
 await request(server).post(path).auth(staff,{type:'bearer'}).set('X-Billing-Actor','forged').set('Idempotency-Key',randomUUID()).send({}).expect(201);assert.equal(lastActor,'f'.repeat(64));assert.equal(lastAuth,'Bearer '+'W'.repeat(48));
});
it('supervisión de cuentas requiere cookie y cambios de configuración requieren CSRF',async()=>{
 await request(server).get('/api/admin/accounts').auth(staff,{type:'bearer'}).expect(401);
 await request(server).get('/api/admin/accounts').set('Cookie',cookie).expect(200);assert.equal(lastActor,'billing-test');
 await request(server).post('/api/admin/accounts/end-payment').set('Cookie',cookie).set('Origin','http://localhost:5173').set('X-Admin-Request','1').send({enabled:true}).expect(403);
});
it('reseñas públicas solo exponen promedios; escritura y consulta propia requieren credencial e idempotencia',async()=>{
 await request(server).get('/api/reviews/products?ids='+id).expect(200);assert.equal(lastPath,'/reviews/products?ids='+id);assert.equal(lastActor,'');
 await request(server).get('/api/reviews/mine').expect(401);await request(server).post('/api/reviews').auth(token,{type:'bearer'}).send({kind:'EXPERIENCE',stars:5}).expect(400);
 await request(server).post('/api/reviews').auth(token,{type:'bearer'}).set('Idempotency-Key',randomUUID()).send({kind:'EXPERIENCE',stars:5}).expect(201);assert.equal(lastAuth,'Bearer '+token);
});
it('atención de cliente y mozo reenvía su credencial, sin publicar rutas internas',async()=>{
 await request(server).get('/api/attention').expect(401);await request(server).post('/api/attention').auth(token,{type:'bearer'}).set('Idempotency-Key',randomUUID()).send({reason:'HELP'}).expect(201);assert.equal(lastPath,'/attention');assert.equal(lastAuth,'Bearer '+token);
 await request(server).post('/api/staff/attention/'+id+'/status').auth(staff,{type:'bearer'}).send({status:'ATTENDING',expectedVersion:0}).expect(201);assert.equal(lastPath,'/staff/attention/'+id+'/status');
 await request(server).get('/api/internal/attention').expect(404);
});
it('moderación y supervisión de atención requieren administrador; cambios exigen CSRF y actor verificado',async()=>{
 await request(server).get('/api/admin/reviews').auth(staff,{type:'bearer'}).expect(401);
 await request(server).get('/api/admin/attention').set('Cookie',cookie).expect(200);assert.equal(lastAuth,'Bearer '+'A'.repeat(48));
 await request(server).post('/api/admin/reviews/'+id+'/moderate').set('Cookie',cookie).set('Origin','http://localhost:5173').set('X-Admin-Request','1').send({status:'HIDDEN',reason:'Motivo controlado de moderación.'}).expect(403);
 await request(server).post('/api/admin/reviews/'+id+'/moderate').set('Cookie',cookie).set('Origin','http://localhost:5173').set('X-Admin-Request','1').set('X-CSRF-Token',csrf).set('X-Billing-Actor','forged').send({status:'HIDDEN',reason:'Motivo controlado de moderación.'}).expect(201);assert.equal(lastActor,'billing-test');
});
