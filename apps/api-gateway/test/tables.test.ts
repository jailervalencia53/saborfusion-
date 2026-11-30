import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../src/configure-app';
import { AdminTableProxyController, TableProxyController } from '../src/tables/table.controller';
import { TableHttpService } from '../src/tables/table-http.service';
describe('Gateway HTTP de mesas', () => {
  let upstream: Server; let app: INestApplication; let server: Server;
  let path = ''; let body = ''; let header: string | undefined;
  const token = 'a'.repeat(64);
  before(async () => {
    upstream = createServer((req,res) => {
      path = req.url ?? ''; header = req.headers.authorization; body = '';
      req.on('data', (chunk: Buffer) => { body += chunk.toString(); });
      req.on('end', () => {
        res.setHeader('Content-Type','application/json');
        if (path.startsWith('/admin') && header !== 'Bearer correct-key') { res.statusCode = 401; res.end('{}'); return; }
        res.end(JSON.stringify(path === '/public/qr/resolve' ? { table: { number: 3, capacity: 4 }, session: { status: 'CLOSED' }, orderingEnabled: false } : { data: [] }));
      });
    });
    await new Promise<void>(resolve => upstream.listen(0,'127.0.0.1',resolve));
    const module = await Test.createTestingModule({ controllers: [TableProxyController,AdminTableProxyController], providers: [TableHttpService,{provide: ConfigService,useValue: new ConfigService({ TABLE_SERVICE_URL: `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`, TABLE_HTTP_TIMEOUT_MS: 1000, CORS_ORIGINS: '' })}] }).compile();
    app = module.createNestApplication(); configureApp(app); await app.init(); server = app.getHttpServer() as Server;
  });
  after(async () => { if(app) await app.close(); if(upstream) { upstream.closeAllConnections(); await new Promise<void>(resolve => upstream.close(() => resolve())); } });
  it('reenvía el QR en cuerpo, conserva la mesa del servidor y no acepta IDs ajenos', async () => {
    const response = await request(server).post('/api/tables/resolve').send({ token }).expect(200).expect('Cache-Control','no-store');
    assert.equal(path, '/public/qr/resolve'); assert.deepEqual(JSON.parse(body), { token }); assert.equal(header,undefined);
    assert.equal((response.body as { table: { number: number } }).table.number,3);
    await request(server).post('/api/tables/resolve').send({ token, tableId:'other' }).expect(400);
    await request(server).post('/api/tables/resolve').send({ token:'bad' }).expect(400);
  });
  it('administración exige Bearer y lo verifica el servicio dueño de los datos', async () => {
    await request(server).get('/api/admin/tables').expect(401);
    await request(server).get('/api/admin/tables').set('Authorization','Bearer wrong').expect(401);
    await request(server).get('/api/admin/tables').set('Authorization','Bearer correct-key').expect(200);
    assert.equal(header,'Bearer correct-key');
    await request(server).post('/api/admin/tables').set('Authorization','Bearer correct-key').send({number:11,capacity:8}).expect(201);
    assert.deepEqual(JSON.parse(body),{number:11,capacity:8});
    await request(server).patch('/api/admin/tables/not-uuid').set('Authorization','Bearer correct-key').send({capacity:4}).expect(400);
  });
  it('vincula una credencial de cliente al QR sin aceptar mesa o sesión del navegador',async()=>{
    const input={qrToken:token,clientToken:'b'.repeat(64)};
    await request(server).post('/api/tables/customer-session').send(input).expect(200).expect('Cache-Control','no-store');
    assert.equal(path,'/public/qr/customer-session');assert.deepEqual(JSON.parse(body),input);
    await request(server).post('/api/tables/customer-session').send({...input,tableId:'forged'}).expect(400);
    await request(server).post('/api/tables/customer-session').send({qrToken:'invalid',clientToken:token}).expect(400);
  });
});
