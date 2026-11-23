import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { type Server } from 'node:http';
import { before, after, describe, it } from 'node:test';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../src/configure-app';
import { PrismaService } from '../src/prisma.service';
import { seedTables } from '../src/seed-data';
import { hashQrToken, newQrToken } from '../src/security';

interface TableResult { id: string; number: number; capacity: number; qrEnabled: boolean; status: string }
interface Files { url: string; pngBase64: string; pdfBase64: string }
describe('Mesas y sesiones con PostgreSQL real', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let server: Server;
  let table: TableResult;
  let other: TableResult;
  let token: string;
  let sessionId: string;
  let clientToken: string;
  const owned: string[] = [];
  const auth = 'Bearer ' + newQrToken();
  const qrToken = (files: Files) => new URLSearchParams(new URL(files.url).hash.slice(1)).get('qr')!;
  const resolve = (value = token) => request(server).post('/public/qr/resolve').send({ token: value });

  before(async () => {
    const url = process.env.TABLE_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test') || new URL(url).pathname === '/' + (process.env.TABLE_DB_NAME || 'saborfusion_table')) throw new Error('Se exige una base exclusiva de pruebas');
    process.env.TABLE_ORDER_SERVICE_KEY=auth.slice(7); process.env.NODE_ENV = 'test'; process.env.TABLE_ADMIN_ENABLED = 'true'; process.env.TABLE_ADMIN_API_KEY = auth.slice(7); process.env.DINING_SESSION_TTL_MINUTES = '10';
    const { AppModule } = await import('../src/app.module.js');
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication(); configureApp(app); await app.init();
    prisma = app.get(PrismaService); server = app.getHttpServer() as Server;
    const taken = new Set((await prisma.table.findMany({ select: { number: true } })).map(row => row.number));
    let candidate = 800;
    for (let index = 0; index < 2; index++) {
      while (taken.has(candidate)) candidate++;
      const response = await request(server).post('/admin/tables').set('Authorization', auth).send({ number: candidate, capacity: 4 }).expect(201);
      const created = response.body as TableResult; owned.push(created.id); taken.add(candidate);
      if (index === 0) table = created; else other = created;
    }
  });
  after(async () => {
    try { if (prisma && owned.length) { await prisma.orderingGrant.deleteMany({where:{session:{tableId:{in:owned}}}}); await prisma.diningSession.deleteMany({ where: { tableId: { in: owned } } }); await prisma.table.deleteMany({ where: { id: { in: owned } } }); } }
    finally { if (app) await app.close(); }
  });
  it('conecta como rol exclusivo y health verifica la base', async () => {
    await request(server).get('/health').expect(200);
    const roles = await prisma.$queryRaw<{ superuser: boolean; db: string }[]>`SELECT rolsuper AS superuser, current_database() AS db FROM pg_roles WHERE rolname=current_user`;
    assert.equal(roles[0]?.superuser, false); assert.ok(roles[0]?.db.endsWith('_test'));
  });
  it('protege administración, rechaza datos extra y permite editar capacidad', async () => {
    await request(server).get('/admin/tables').expect(401);
    await request(server).post('/admin/tables/' + table.id + '/sessions').set('Authorization', 'Bearer wrong').expect(401);
    await request(server).patch('/admin/tables/' + table.id).set('Authorization', auth).send({ capacity: 8 }).expect(200);
    assert.equal((await prisma.table.findUniqueOrThrow({ where: { id: table.id } })).capacity, 8);
    await request(server).patch('/admin/tables/' + table.id).set('Authorization', auth).send({ capacity: 0 }).expect(400);
    await request(server).patch('/admin/tables/' + table.id).set('Authorization', auth).send({ qrTokenHash: 'x' }).expect(400);
  });
  it('emite archivos, persiste solo el hash y resuelve sin exponer identificadores de sesión', async () => {
    const response = await request(server).post('/admin/tables/' + table.id + '/qr').set('Authorization', auth).expect(201);
    const files = response.body as Files; token = qrToken(files);
    const stored = await prisma.table.findUniqueOrThrow({ where: { id: table.id } });
    assert.equal(stored.qrTokenHash, hashQrToken(token)); assert.notEqual(stored.qrTokenHash, token);
    assert.equal(Buffer.from(files.pdfBase64,'base64').subarray(0,5).toString(), '%PDF-');
    const publicResponse = await resolve().expect(200);
    assert.equal((publicResponse.body as { table: { number: number } }).table.number, table.number);
    for (const field of ['qrTokenHash','sessionId','tableId',auth.slice(7), token]) assert.ok(!JSON.stringify(publicResponse.body).includes(field));
    assert.equal((publicResponse.body as { orderingEnabled: boolean }).orderingEnabled, false);
    const admin = await request(server).get('/admin/tables').set('Authorization', auth).expect(200);
    assert.ok(!JSON.stringify(admin.body).includes('qrTokenHash'));
  });
  it('rechaza QR inválido, adivinado y parámetros para asignarse otra mesa o sesión', async () => {
    await resolve('invalid').expect(400); await resolve(newQrToken()).expect(404);
    await request(server).post('/public/qr/resolve').send({ token, tableId: other.id, sessionId: randomUUID() }).expect(400);
    await request(server).post('/public/qr/resolve').send({ tableId: other.id }).expect(400);
  });
  it('serializa aperturas concurrentes y solo permite una sesión abierta por mesa', async () => {
    const results = await Promise.all([1,2].map(() => request(server).post('/admin/tables/' + table.id + '/sessions').set('Authorization', auth)));
    assert.deepEqual(results.map(result => result.status).sort(), [201,409]);
    sessionId = (results.find(result => result.status === 201)!.body as { id: string }).id;
    const response = await resolve().expect(200);
    assert.equal((response.body as { session: { status: string } }).session.status, 'OPEN');
    assert.equal(await prisma.diningSession.count({ where: { tableId: table.id, status: 'OPEN' } }), 1);
  });
  it('autoriza clientes con tokens privados, revocables y ligados a sesiones abiertas',async()=>{
    const path=`/admin/tables/${table.id}/sessions/${sessionId}/grants`;
    const check=(value:string,intent='CREATE')=>request(server).post('/internal/ordering/validate').set('Authorization',auth).send({token:value,intent});
    await request(server).post(path).send({fulfillment:'DINE_IN'}).expect(401);
    await request(server).post(`/admin/tables/${other.id}/sessions/${sessionId}/grants`).set('Authorization',auth).send({fulfillment:'DINE_IN'}).expect(401);
    await check(token).expect(401);
    const result=await request(server).post(path).set('Authorization',auth).send({fulfillment:'DINE_IN'}).expect(201);
    clientToken=result.body.token as string;
    assert.equal((await prisma.orderingGrant.findUniqueOrThrow({where:{id:result.body.grantId as string}})).tokenHash,hashQrToken(clientToken));
    const access=await check(clientToken).expect(200);assert.equal(access.body.tableId,table.id);
    await request(server).post('/internal/ordering/validate').send({token:clientToken,intent:'CREATE'}).expect(401);
    await check(clientToken,'INVALID').expect(400);
    await prisma.table.update({where:{id:table.id},data:{active:false}});await check(clientToken).expect(401);await prisma.table.update({where:{id:table.id},data:{active:true}});
    await prisma.orderingGrant.update({where:{id:result.body.grantId as string},data:{expiresAt:new Date(0)}});await check(clientToken).expect(401);
    await request(server).post(path+'/revoke').set('Authorization',auth).expect(200);await check(clientToken).expect(401);
    const renewed=await request(server).post(path).set('Authorization',auth).send({fulfillment:'DINE_IN'}).expect(201);clientToken=renewed.body.token as string;
  });
  it('impide cerrar una sesión mediante otra mesa y deja consultar una sesión cerrada sin reabrirla', async () => {
    await request(server).post(`/admin/tables/${other.id}/sessions/${sessionId}/close`).set('Authorization', auth).expect(404);
    await request(server).post(`/admin/tables/${table.id}/sessions/${sessionId}/close`).expect(401);
    await request(server).post(`/admin/tables/${table.id}/sessions/${sessionId}/close`).set('Authorization', 'Bearer ' + token).expect(401);
    await request(server).post(`/admin/tables/${table.id}/sessions/${sessionId}/close`).set('Authorization', auth).expect(200);
    await request(server).post(`/admin/tables/${table.id}/sessions/${sessionId}/close`).set('Authorization', auth).expect(200);
    await request(server).post('/internal/ordering/validate').set('Authorization',auth).send({token:clientToken,intent:'CREATE'}).expect(401);
    await request(server).post('/internal/ordering/validate').set('Authorization',auth).send({token:clientToken,intent:'READ'}).expect(200);
    const response = await resolve().expect(200);
    assert.equal((response.body as { session: { status: string } }).session.status, 'CLOSED');
    assert.equal(await prisma.diningSession.count({ where: { tableId: table.id, status: 'OPEN' } }), 0);
  });
  it('expira sesiones vencidas en el servidor y libera la mesa', async () => {
    const issued = await request(server).post('/admin/tables/' + other.id + '/qr').set('Authorization', auth).expect(201);
    await prisma.diningSession.create({ data: { id: randomUUID(), tableId: other.id, openedAt: new Date(Date.now()-120000), expiresAt: new Date(Date.now()-60000) } });
    await prisma.table.update({ where: { id: other.id }, data: { status: 'OCCUPIED' } });
    const response = await resolve(qrToken(issued.body as Files)).expect(200);
    assert.equal((response.body as {session:{status:string}}).session.status, 'EXPIRED');
    assert.equal(await prisma.diningSession.count({ where: { tableId: other.id, status: 'EXPIRED' } }), 1);
    assert.equal((await prisma.table.findUniqueOrThrow({ where: { id: other.id } })).status, 'AVAILABLE');
  });
  it('reemplazar y revocar invalida tokens previos y cierra sesiones', async () => {
    await request(server).post('/admin/tables/' + table.id + '/sessions').set('Authorization', auth).expect(201);
    const response = await request(server).post('/admin/tables/' + table.id + '/qr').set('Authorization', auth).expect(201);
    const next = qrToken(response.body as Files); await resolve(token).expect(404); token = next;
    await resolve().expect(200); assert.equal(await prisma.diningSession.count({ where: { tableId: table.id, status: 'OPEN' } }), 0);
    await request(server).delete('/admin/tables/' + table.id + '/qr').set('Authorization', auth).expect(200);
    await resolve().expect(404);
  });
  it('una mesa inactiva o fuera de servicio no resuelve QR ni permite abrir sesión', async () => {
    const response = await request(server).post('/admin/tables/' + table.id + '/qr').set('Authorization', auth).expect(201); token = qrToken(response.body as Files);
    await request(server).patch('/admin/tables/' + table.id).set('Authorization', auth).send({ active: false }).expect(200);
    await resolve().expect(404);
    await request(server).post('/admin/tables/' + table.id + '/sessions').set('Authorization', auth).expect(409);
    await request(server).patch('/admin/tables/' + table.id).set('Authorization', auth).send({ active: true, status: 'OUT_OF_SERVICE' }).expect(200);
    await resolve().expect(404);
  });
  it('seed idempotente asigna capacidades y conserva mesas previas, incluidos estado y QR', async () => {
    const beforeIds = new Set((await prisma.table.findMany({ select: { id: true } })).map(row => row.id));
    let first = await prisma.table.findUnique({ where: { number: 1 } });
    if (!first) { first = await prisma.table.create({ data: { id: randomUUID(), number: 1, capacity: 6, active: false, qrTokenHash: hashQrToken(newQrToken()) } }); owned.push(first.id); }
    try {
      await seedTables(prisma); await seedTables(prisma);
      assert.deepEqual(await prisma.table.findUnique({ where: { number: 1 } }), first);
      for (let number = 2; number <= 10; number++) {
        const row = await prisma.table.findUniqueOrThrow({ where: { number } });
        if (!beforeIds.has(row.id)) assert.equal(row.capacity, number <= 7 ? 4 : 8);
      }
      assert.equal(await prisma.table.count({ where: { number: { lte: 10 } } }), 10);
    } finally { for (const row of await prisma.table.findMany({ select: { id: true } })) if (!beforeIds.has(row.id) && !owned.includes(row.id)) owned.push(row.id); }
  });
});
