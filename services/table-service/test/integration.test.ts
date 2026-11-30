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
    process.env.TABLE_STAFF_SERVICE_KEY='r'.repeat(48);process.env.TABLE_WAITER_SERVICE_KEY='w'.repeat(48);process.env.TABLE_ORDER_SERVICE_KEY=auth.slice(7); process.env.NODE_ENV = 'test'; process.env.TABLE_ADMIN_ENABLED = 'true'; process.env.TABLE_ADMIN_API_KEY = auth.slice(7); process.env.DINING_SESSION_TTL_MINUTES = '10';
    process.env.TABLE_QR_STORAGE_KEY='e'.repeat(64);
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
  it('archivo oficial cifrado permite exportar sin rotar y desaparece al eliminar QR',async()=>{
    const route='/admin/tables/'+other.id+'/qr';
    const issued=await request(server).post(route).set('Authorization',auth).expect(201);
    const before=await prisma.table.findUniqueOrThrow({where:{id:other.id}});
    assert.ok(before.qrArchive);assert.ok(!before.qrArchive.includes(issued.body.url as string));
    await request(server).get(route).expect(401);
    const preview=await request(server).get(route).set('Authorization',auth).expect(200).expect('Cache-Control','no-store');assert.ok(preview.body.pngBase64);assert.equal(preview.body.url,issued.body.url);
    const files=await request(server).get(route+'?format=files').set('Authorization',auth).expect(200);assert.equal(files.body.url,issued.body.url);
    await request(server).post(route+'/archive').set('Authorization',auth).send({url:issued.body.url}).expect(201);
    assert.equal((await prisma.table.findUniqueOrThrow({where:{id:other.id}})).qrTokenHash,before.qrTokenHash);
    const forged=new URL(issued.body.url as string);forged.hash='qr='+'a'.repeat(64);
    await request(server).post(route+'/archive').set('Authorization',auth).send({url:forged.toString()}).expect(409);
    await request(server).delete(route).set('Authorization',auth).expect(200);await request(server).get(route).set('Authorization',auth).expect(404);
    assert.ok(await prisma.table.findUnique({where:{id:other.id}}));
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
  it('QR activa clientes sin códigos, conserva identidad al reintentar y no acepta IDs de otra mesa',async()=>{
    const clientToken=newQrToken();const input={qrToken:token,clientToken};
    const response=await request(server).post('/public/qr/customer-session').send(input).expect(200);
    const repeated=await request(server).post('/public/qr/customer-session').send(input).expect(200);
    assert.equal(response.body.grantId,repeated.body.grantId);
    assert.ok(!JSON.stringify(response.body).includes(clientToken));
    const check=await request(server).post('/internal/ordering/validate').set('Authorization',auth).send({token:clientToken,intent:'CREATE'}).expect(200);
    assert.equal(check.body.tableId,table.id);
    await request(server).post('/public/qr/customer-session').send({...input,tableId:other.id}).expect(400);
    await request(server).post('/public/qr/customer-session').send({...input,qrToken:newQrToken()}).expect(401);
    await prisma.orderingGrant.update({where:{id:response.body.grantId as string},data:{revokedAt:new Date()}});
    await request(server).post('/public/qr/customer-session').send(input).expect(409);
    await request(server).post('/internal/ordering/validate-grant').send({grantId:response.body.grantId,intent:'CREATE'}).expect(401);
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
    await request(server).get('/admin/tables').set('Authorization',auth).expect(200);
    await request(server).get('/admin/tables/'+other.id).set('Authorization',auth).expect(200);
    assert.equal(await prisma.diningSession.count({where:{tableId:other.id,status:'OPEN'}}),1);
    const response = await resolve(qrToken(issued.body as Files)).expect(200);
    assert.equal((response.body as {session:{status:string}}).session.status, 'EXPIRED');
    assert.equal(await prisma.diningSession.count({ where: { tableId: other.id, status: 'EXPIRED' } }), 1);
    assert.equal((await prisma.table.findUniqueOrThrow({ where: { id: other.id } })).status, 'AVAILABLE');
  });
  it('protege visitas abiertas antes de cambiar capacidad, QR o estado y conserva su historial', async () => {
    const opened=await request(server).post('/admin/tables/' + table.id + '/sessions').set('Authorization', auth).expect(201);
    await request(server).post('/admin/tables/' + table.id + '/qr').set('Authorization', auth).expect(409);
    await request(server).delete('/admin/tables/' + table.id + '/qr').set('Authorization', auth).expect(409);
    await request(server).patch('/admin/tables/' + table.id).set('Authorization', auth).send({active:false}).expect(409);
    await request(server).patch('/admin/tables/' + table.id).set('Authorization', auth).send({number:799}).expect(409);
    assert.equal((await prisma.diningSession.findUniqueOrThrow({where:{id:opened.body.id as string}})).status,'OPEN');
    await request(server).post('/admin/tables/' + table.id + '/sessions/'+(opened.body.id as string)+'/close').set('Authorization',auth).expect(200);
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
  it('el permiso de mozo abre con personas, valida capacidad y no concede administración',async()=>{
    const path='/internal/staff/tables/'+other.id+'/sessions';const write='Bearer '+'w'.repeat(48);const read='Bearer '+'r'.repeat(48);
    await request(server).post(path).send({guestCount:2}).expect(401);
    await request(server).post(path).set('Authorization',read).send({guestCount:2}).expect(401);
    await request(server).post(path).set('Authorization',write).send({guestCount:0}).expect(400);
    await request(server).post(path).set('Authorization',write).send({guestCount:5}).expect(409);
    await request(server).post(path).set('Authorization',write).send({guestCount:2,capacity:8}).expect(400);
    const opened=await request(server).post(path).set('Authorization',write).send({guestCount:2}).expect(201);
    const session=await prisma.diningSession.findUniqueOrThrow({where:{id:opened.body.id as string}});assert.equal(session.guestCount,2);
    await request(server).post(path).set('Authorization',write).send({guestCount:2}).expect(409);
    await request(server).patch('/admin/tables/'+other.id).set('Authorization',write).send({capacity:8}).expect(401);
    await request(server).post(path+'/'+session.id+'/close').set('Authorization',read).expect(401);
    await request(server).post(path+'/'+session.id+'/close').set('Authorization',write).expect(200);
    assert.equal((await prisma.table.findUniqueOrThrow({where:{id:other.id}})).capacity,4);
  });
  it('solo administración controla el interruptor; el QR conserva su enlace y la visita inicia sin abrirla el mozo',async()=>{
    let number=700;while(await prisma.table.findUnique({where:{number}}))number++;
    const created=await request(server).post('/admin/tables').set('Authorization',auth).send({number,capacity:4}).expect(201);const id=created.body.id as string;owned.push(id);
    const route='/admin/tables/'+id+'/qr';const issued=await request(server).post(route).set('Authorization',auth).expect(201);const qr=qrToken(issued.body as Files),first=newQrToken(),second=newQrToken();
    const stored=await prisma.table.findUniqueOrThrow({where:{id}});
    await request(server).patch(route+'/status').send({active:false}).expect(401);
    await request(server).patch(route+'/status').set('Authorization','Bearer '+'w'.repeat(48)).send({active:false}).expect(401);
    await request(server).patch(route+'/status').set('Authorization',auth).send({active:false}).expect(200);
    const resolveOff=await resolve(qr).expect(200);assert.equal(resolveOff.body.qrActive,false);
    await request(server).post('/public/qr/customer-session').send({qrToken:qr,clientToken:first}).expect(409);
    await request(server).post('/internal/staff/tables/'+id+'/sessions').set('Authorization','Bearer '+'w'.repeat(48)).send({guestCount:2}).expect(409);
    await request(server).patch(route+'/status').set('Authorization',auth).send({active:true}).expect(200);
    assert.equal(await prisma.diningSession.count({where:{tableId:id}}),0);
    const joins=await Promise.all([first,second].map(clientToken=>request(server).post('/public/qr/customer-session').send({qrToken:qr,clientToken})));assert.deepEqual(joins.map(r=>r.status),[200,200]);
    const visit=await prisma.diningSession.findFirstOrThrow({where:{tableId:id,status:'OPEN'}});assert.equal(await prisma.diningSession.count({where:{tableId:id,status:'OPEN'}}),1);
    const guests='/internal/staff/tables/'+id+'/sessions/'+visit.id+'/guests';
    await request(server).patch(guests).set('Authorization','Bearer '+'r'.repeat(48)).send({guestCount:3}).expect(401);
    await request(server).patch(guests).set('Authorization','Bearer '+'w'.repeat(48)).send({guestCount:3}).expect(200);
    await request(server).patch(guests).set('Authorization','Bearer '+'w'.repeat(48)).send({guestCount:5}).expect(409);
    await request(server).patch(route+'/status').set('Authorization',auth).send({active:false}).expect(409);
    const close='/internal/staff/tables/'+id+'/sessions/'+visit.id+'/close';await request(server).post(close).set('Authorization','Bearer '+'w'.repeat(48)).expect(200);
    assert.equal((await prisma.table.findUniqueOrThrow({where:{id}})).qrActive,true);
    await request(server).post('/public/qr/customer-session').send({qrToken:qr,clientToken:first}).expect(409);
    assert.equal(await prisma.diningSession.count({where:{tableId:id,status:'OPEN'}}),0);
    await request(server).post('/public/qr/customer-session').send({qrToken:qr,clientToken:newQrToken()}).expect(200);
    const next=await prisma.diningSession.findFirstOrThrow({where:{tableId:id,status:'OPEN'}});assert.notEqual(next.id,visit.id);
    await request(server).post('/internal/staff/tables/'+id+'/sessions/'+next.id+'/close').set('Authorization','Bearer '+'w'.repeat(48)).expect(200);
    await request(server).patch(route+'/status').set('Authorization',auth).send({active:false}).expect(200);
    const after=await prisma.table.findUniqueOrThrow({where:{id}});assert.equal(after.qrTokenHash,stored.qrTokenHash);assert.equal(after.qrArchive,stored.qrArchive);assert.equal(await prisma.diningSession.count({where:{tableId:id}}),2);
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
