import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { INestApplication } from '@nestjs/common';
import { HttpException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import { AdminStore } from '../src/admin/admin-security';
import { StaffHttpService } from '../src/staff/staff.controller';
import { CashierHttp } from '../src/staff/cashier.controller';
import { KitchenHttpService } from '../src/kitchen/kitchen.controller';
import { configureApp } from '../src/configure-app';
const { hashPassword } = require('@saborfusion/admin-security') as { hashPassword: (value: string) => Promise<string> };

describe('Personal: contraseña por rol, privilegios y origen', () => {
  let app: INestApplication;
  const previous = { ...process.env }, origin = 'http://localhost:5173';
  const memory = new Map<string, string>(), counts = new Map<string, number>();
  const passwords = { ADMIN: 'Admin de prueba segura', WAITER: 'Mozo de prueba segura', KITCHEN: 'Cocina de prueba segura',CASHIER:'Caja de prueba segura' };
  const forwarded: { role: string; body: unknown }[] = [];
  const stored = {
    get: async (key: string) => memory.get(key) || null,
    set: async (key: string, value: string) => { memory.set(key, value); },
    delete: async (key: string) => { memory.delete(key); },
    limit: async (key: string, max: number) => { const count = (counts.get(key) || 0) + 1; counts.set(key, count); if (count > max) throw new HttpException('Demasiados intentos', 429); },
  };
  before(async () => {
    Object.assign(process.env, { NODE_ENV: 'test', ADMIN_ALLOWED_ORIGINS: origin, ADMIN_USERNAME: 'otro-admin',
      ADMIN_PASSWORD_HASH: await hashPassword(passwords.ADMIN), WAITER_PASSWORD_HASH: await hashPassword(passwords.WAITER),
      KITCHEN_PASSWORD_HASH: await hashPassword(passwords.KITCHEN),CASHIER_PASSWORD_HASH:await hashPassword(passwords.CASHIER),CASHIER_ACCESS_KEY:'x'.repeat(48), STAFF_ACCESS_KEY: 'w'.repeat(48), KITCHEN_STAFF_ACCESS_KEY: 'k'.repeat(48) });
    const { AppModule } = await import('../src/app.module.js');
    const upstream = (role: 'waiter' | 'kitchen') => ({ request: async (_method: string, _path: string, _auth: unknown, body: unknown) => {
      forwarded.push({ role, body });
      return { token: (role === 'waiter' ? 'a' : 'b').repeat(64), role, expiresAt: new Date(Date.now() + 60000).toISOString() };
    } });
    const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AdminStore).useValue(stored)
      .overrideProvider(StaffHttpService).useValue(upstream('waiter')).overrideProvider(KitchenHttpService).useValue(upstream('kitchen')).overrideProvider(CashierHttp).useValue({request:async()=>({token:'c'.repeat(64),role:'cashier',expiresAt:new Date(Date.now()+60000).toISOString()})}).compile();
    app = module.createNestApplication(); configureApp(app); await app.init();
  });
  beforeEach(() => { counts.clear(); forwarded.length = 0; });
  after(async () => { await app?.close(); for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key]; Object.assign(process.env, previous); });
  const login = (role: string, password: string) => request(app.getHttpServer()).post('/api/personal/login').set('Origin', origin).set('X-Admin-Request', '1').send({ role, password });
  it('rechaza origen ajeno o ausente y cuerpos con campos extra', async () => {
    await request(app.getHttpServer()).post('/api/personal/login').send({ role: 'WAITER', password: passwords.WAITER }).expect(403);
    await request(app.getHttpServer()).post('/api/personal/login').set('Origin', 'http://intruso.example').set('X-Admin-Request', '1').send({ role: 'WAITER', password: passwords.WAITER }).expect(403);
    await request(app.getHttpServer()).post('/api/personal/login').set('Origin', origin).set('X-Admin-Request', '1').send({ role: 'WAITER', password: passwords.WAITER, token: 'extra' }).expect(400);
    await login('OWNER', passwords.ADMIN).expect(400);
  });
  it('una contraseña de mozo no permite acceder como cocina ni administrador', async () => {
    await login('KITCHEN', passwords.WAITER).expect(401);
    await login('ADMIN', passwords.WAITER).expect(401);
    assert.equal(forwarded.length, 0);
  });
  it('canjea la contraseña por la sesión de su rol sin devolver la clave interna', async () => {
    for (const role of ['WAITER', 'KITCHEN'] as const) {
      const result = await login(role, passwords[role]).expect(201);
      assert.equal(result.body.role, role);
      assert.equal(result.body.session.role, role === 'WAITER' ? 'waiter' : 'kitchen');
      assert.equal(result.body.session.token.length, 64);
      assert.ok(!result.text.includes(passwords[role]));
      assert.ok(!result.text.includes(process.env.STAFF_ACCESS_KEY!));
      assert.ok(!result.text.includes(process.env.KITCHEN_STAFF_ACCESS_KEY!));
    }
    assert.deepEqual(forwarded, [{ role: 'waiter', body: { key: process.env.STAFF_ACCESS_KEY } }, { role: 'kitchen', body: { key: process.env.KITCHEN_STAFF_ACCESS_KEY } }]);
    await request(app.getHttpServer()).get('/api/admin/products').set('Authorization', 'Bearer ' + 'a'.repeat(64)).expect(401);
  });
  it('administrador entra sin usuario y conserva cookie HttpOnly y CSRF', async () => {
    const result = await login('ADMIN', passwords.ADMIN).expect(201);
    assert.equal(result.body.session.username, 'otro-admin');
    assert.equal(result.body.session.role, 'ADMIN');
    const setCookie = (result.headers['set-cookie'] as unknown as string[])[0]!;
    assert.match(setCookie, /HttpOnly; SameSite=Strict/);
    const cookie = setCookie.split(';')[0]!;
    await request(app.getHttpServer()).get('/api/admin/auth/session').set('Cookie', cookie).expect(200);
    await request(app.getHttpServer()).delete('/api/admin/auth/session').set('Origin', origin).set('X-Admin-Request', '1').set('Cookie', cookie).expect(403);
    await request(app.getHttpServer()).delete('/api/admin/auth/session').set('Origin', origin).set('X-Admin-Request', '1').set('X-CSRF-Token', result.body.session.csrf).set('Cookie', cookie).expect(200);
    await request(app.getHttpServer()).get('/api/admin/auth/session').set('Cookie', cookie).expect(401);
  });
  it('caja requiere su propia contraseña y no concede administración',async()=>{
    await login('CASHIER',passwords.WAITER).expect(401);
    const result=await login('CASHIER',passwords.CASHIER).expect(201);
    assert.equal(result.body.session.role,'cashier');
    await request(app.getHttpServer()).get('/api/admin/auth/session').set('Authorization','Bearer '+result.body.session.token).expect(401);
  });
  it('falla cerrado cuando el rol aún no tiene contraseña configurada', async () => {
    const config = app.get(ConfigService), hash = config.get<string>('WAITER_PASSWORD_HASH');
    config.set('WAITER_PASSWORD_HASH', '');
    try { await login('WAITER', passwords.WAITER).expect(503); assert.equal(forwarded.length, 0); }
    finally { config.set('WAITER_PASSWORD_HASH', hash); }
  });
  it('cambiar de administrador a mozo revoca la cookie administrativa anterior', async () => {
    const admin = await login('ADMIN', passwords.ADMIN).expect(201);
    const cookie = (admin.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;
    await request(app.getHttpServer()).post('/api/personal/login').set('Origin', origin).set('X-Admin-Request', '1').set('Cookie', cookie)
      .send({ role: 'WAITER', password: passwords.WAITER }).expect(201);
    await request(app.getHttpServer()).get('/api/admin/auth/session').set('Cookie', cookie).expect(401);
  });
  it('limita intentos combinados entre roles antes de permitir otro acceso', async () => {
    for (let i = 0; i < 10; i++) await login('WAITER', 'incorrecta').expect(401);
    await login('KITCHEN', passwords.KITCHEN).expect(429);
  });
});
