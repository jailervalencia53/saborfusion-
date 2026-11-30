import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after,before,describe,it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createServer,type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import { AdminSecurity,AdminStore } from '../src/admin/admin-security';
import { environmentSchema } from '../src/config/environment';
import { configureApp } from '../src/configure-app';
const passwords=require('@saborfusion/admin-security') as {hashPassword:(value:string)=>Promise<string>;verifyPassword:(value:string,hash:string)=>Promise<boolean>};
describe('Administración: sesión HttpOnly, aislamiento y CSRF',()=>{
  let app:INestApplication,server:Server,source:Server;let cookie='',csrf='',forwarded='';
  const password=randomUUID()+'Strong!',origin='http://localhost:5173',memory=new Map<string,string>(),counts=new Map<string,number>();
  const previous={...process.env};
  const stored={get:async(key:string)=>memory.get(key)||null,set:async(key:string,value:string)=>{memory.set(key,value);},delete:async(key:string)=>{memory.delete(key);},limit:async(key:string,max:number)=>{const count=(counts.get(key)||0)+1;counts.set(key,count);if(count>max){const {HttpException}=await import('@nestjs/common');throw new HttpException('Límite',429);}}};
  before(async()=>{
    source=createServer((req,res)=>{forwarded=req.headers.authorization||'';res.setHeader('Content-Type','application/json');res.end(JSON.stringify({data:[],meta:{totalPages:0}}));});await new Promise<void>(resolve=>source.listen(0,'127.0.0.1',resolve));
    Object.assign(process.env,{NODE_ENV:'test',ADMIN_USERNAME:'admin',ADMIN_PASSWORD_HASH:await passwords.hashPassword(password),ADMIN_ALLOWED_ORIGINS:origin,MENU_ADMIN_API_KEY:'m'.repeat(48),TABLE_ADMIN_API_KEY:'t'.repeat(48),MENU_SERVICE_URL:'http://127.0.0.1:'+(source.address() as AddressInfo).port});
    const {AppModule}=await import('../src/app.module.js');const module=await Test.createTestingModule({imports:[AppModule]}).overrideProvider(AdminStore).useValue(stored).compile();app=module.createNestApplication();configureApp(app);await app.init();server=app.getHttpServer() as Server;
  });
  after(async()=>{await app?.close();source?.closeAllConnections();if(source)await new Promise<void>(resolve=>source.close(()=>resolve()));for(const key of Object.keys(process.env))if(!(key in previous))delete process.env[key];Object.assign(process.env,previous);});
  const login=()=>request(server).post('/api/admin/auth/login').set('Origin',origin).set('X-Admin-Request','1').send({username:'admin',password});
  it('scrypt verifica la contraseña sin guardar texto plano y rechaza hash manipulado',async()=>{const hash=process.env.ADMIN_PASSWORD_HASH!;assert.ok(!hash.includes(password));assert.equal(await passwords.verifyPassword(password,hash),true);assert.equal(await passwords.verifyPassword('wrong',hash),false);assert.equal(await passwords.verifyPassword(password,hash.replace('131072','1')),false);});
  it('producción exige HTTPS y cookie Secure; el hash entre comillas se conserva al leer .env',()=>{
    const base={NODE_ENV:'production',ADMIN_COOKIE_SECURE:true,ADMIN_ALLOWED_ORIGINS:'https://restaurant.example'};
    assert.equal(environmentSchema.validate(base).error,undefined);assert.ok(environmentSchema.validate({...base,ADMIN_COOKIE_SECURE:false}).error);assert.ok(environmentSchema.validate({...base,ADMIN_ALLOWED_ORIGINS:'http://restaurant.example'}).error);
    assert.ok(environmentSchema.validate({NODE_ENV:'production',ADMIN_COOKIE_SECURE:true}).error);
    const security=new AdminSecurity(stored as unknown as AdminStore,new ConfigService({ADMIN_COOKIE_SECURE:true}));assert.match(security.cookie('a'.repeat(64),7200),/; Secure$/);
    const dotenv=require('dotenv') as {parse:(text:string)=>Record<string,string>};const hash=process.env.ADMIN_PASSWORD_HASH!;assert.equal(dotenv.parse("ADMIN_PASSWORD_HASH='"+hash+"'").ADMIN_PASSWORD_HASH,hash);
  });
  it('bloquea al cliente, al mozo y a claves administrativas sin cookie del Gateway',async()=>{for(const token of ['', 'customer-token','staff-token','m'.repeat(48)]){await request(server).get('/api/admin/products').set('Authorization','Bearer '+token).expect(401);await request(server).get('/api/admin/tables').set('Authorization','Bearer '+token).expect(401);}await request(server).get('/api/ADMIN/products').expect(401);});
  it('protege login contra CSRF, origen ajeno, JSON extra y contraseña equivocada',async()=>{
    await request(server).post('/api/admin/auth/login').send({username:'admin',password}).expect(403);
    await request(server).post('/api/admin/auth/login').set('Origin','http://foreign.example').set('X-Admin-Request','1').send({username:'admin',password}).expect(403);
    await request(server).post('/api/admin/auth/login').set('Origin',origin).set('X-Admin-Request','1').send({username:'admin',password,role:'ADMIN'}).expect(400);
    await request(server).post('/api/admin/auth/login').set('Origin',origin).set('X-Admin-Request','1').send({username:'admin',password:'wrong'}).expect(401);
  });
  it('inicia sesión con cookie HttpOnly y no expone claves internas ni hash',async()=>{const response=await login().expect(201);const cookies=response.headers['set-cookie'] as unknown as string[];assert.match(cookies[0]!,/HttpOnly; SameSite=Strict/);assert.match(cookies[0]!,/Path=\/api\/admin/);cookie=cookies[0]!.split(';')[0]!;csrf=(response.body as {csrf:string}).csrf;assert.equal((response.body as {role:string}).role,'ADMIN');assert.ok(!JSON.stringify(response.body).includes(process.env.ADMIN_PASSWORD_HASH!));assert.ok(!JSON.stringify([...memory.keys()]).includes(cookie.split('=')[1]!));});
  it('solo después de autorizar reenvía la clave interna y exige CSRF en escrituras',async()=>{
    await request(server).get('/api/admin/products').set('Cookie',cookie).set('Authorization','Bearer forged').expect(200);assert.equal(forwarded,'Bearer '+'m'.repeat(48));
    await request(server).post('/api/admin/products').set('Cookie',cookie).set('Origin',origin).set('X-Admin-Request','1').send({name:'Demo'}).expect(403);
    await request(server).post('/api/admin/products').set('Cookie',cookie).set('Origin',origin).set('X-Admin-Request','1').set('X-CSRF-Token',csrf).send({name:'Demo'}).expect(201);
    await request(server).post('/api/admin/tables/'+randomUUID()+'/sessions').set('Cookie',cookie).set('Origin',origin).set('X-Admin-Request','1').set('X-CSRF-Token',csrf).send({}).expect(403);
  });
  it('logout invalida la sesión y rechaza la reutilización de la cookie',async()=>{await request(server).delete('/api/admin/auth/session').set('Cookie',cookie).set('Origin',origin).set('X-Admin-Request','1').set('X-CSRF-Token',csrf).expect(200);await request(server).get('/api/admin/auth/session').set('Cookie',cookie).expect(401);});
  it('rechaza sesiones vencidas, otro rol y después de rotar la contraseña',async()=>{
    const response=await login().expect(201);const cookies=response.headers['set-cookie'] as unknown as string[];const current=cookies[0]!.split(';')[0]!;const entry=[...memory.entries()].find(([key])=>key.startsWith('session:'))!;const original=JSON.parse(entry[1]) as Record<string,unknown>;
    memory.set(entry[0],JSON.stringify({...original,expiresAt:new Date(0).toISOString()}));await request(server).get('/api/admin/auth/session').set('Cookie',current).expect(401);
    memory.set(entry[0],JSON.stringify({...original,role:'STAFF'}));await request(server).get('/api/admin/auth/session').set('Cookie',current).expect(401);
    memory.set(entry[0],JSON.stringify(original));const configuration=app.get(ConfigService),old=configuration.get<string>('ADMIN_PASSWORD_HASH');
    // En uso normal se carga la configuración nueva al recrear Gateway.
    try{configuration.set('ADMIN_PASSWORD_HASH',await passwords.hashPassword(password));await request(server).get('/api/admin/auth/session').set('Cookie',current).expect(401);}finally{configuration.set('ADMIN_PASSWORD_HASH',old);}
  });
  it('limita intentos de login sin crear sesiones por contraseñas incorrectas',async()=>{counts.clear();for(let index=0;index<10;index++)await request(server).post('/api/admin/auth/login').set('Origin',origin).set('X-Admin-Request','1').send({username:'admin',password:'wrong'}).expect(401);await login().expect(429);});
});
