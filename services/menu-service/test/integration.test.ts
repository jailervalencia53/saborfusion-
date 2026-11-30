import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../src/configure-app';
import { PrismaService } from '../src/prisma.service';

interface Entity { id: string; name: string; price?: string; currency?: string }
interface Listing { data: Entity[]; meta: { total: number; page: number; totalPages: number } }

describe('Menu HTTP + PostgreSQL real', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let server: Server;
  let category: Entity;
  let hiddenCategory: Entity;
  let product: Entity;
  const categories: string[] = [];
  const prefix = `integration-${randomUUID()}`;
  const key = randomUUID() + randomUUID();
  const auth = `Bearer ${key}`;
  const body = { name: prefix + '-Lomo', description: 'Plato de integración', price: '25.50', preparationMinutes: 20 };

  before(async () => {
    const url = process.env.MENU_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test') || new URL(url).pathname === '/' + (process.env.MENU_DB_NAME || 'saborfusion_menu')) {
      throw new Error('Se exige una base exclusiva terminada en _test; no se ejecuta sobre datos de desarrollo');
    }
    process.env.NODE_ENV = 'test';
    process.env.MENU_ADMIN_ENABLED = 'true';
    process.env.MENU_ADMIN_API_KEY = key;
    const { AppModule } = await import('../src/app.module.js');
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    server = app.getHttpServer() as Server;
    for (const active of [true, false]) {
      const response = await request(server).post('/admin/categories').set('Authorization', auth).send({ name: prefix + (active ? '-active' : '-hidden'), active }).expect(201);
      const entity = response.body as Entity;
      categories.push(entity.id);
      if (active) category = entity;
      else hiddenCategory = entity;
    }
    const response = await request(server).post('/admin/products').set('Authorization', auth).send({ ...body, categoryId: category.id }).expect(201);
    product = response.body as Entity;
    await request(server).post('/admin/products').set('Authorization', auth).send({ ...body, name: prefix + '-unavailable', categoryId: category.id, available: false }).expect(201);
    await request(server).post('/admin/products').set('Authorization', auth).send({ ...body, name: prefix + '-hidden', categoryId: hiddenCategory.id }).expect(201);
  });

  after(async () => {
    try {
      if (prisma && categories.length) {
        await prisma.product.deleteMany({ where: { categoryId: { in: categories } } });
        await prisma.category.deleteMany({ where: { id: { in: categories } } });
      }
    } finally { if (app) await app.close(); }
  });

  it('health verifica PostgreSQL', async () => { await request(server).get('/health').expect(200); });
  it('usa una base exclusiva de pruebas y un rol sin privilegios administrativos', async () => {
    const rows = await prisma.$queryRaw<{ database: string; superuser: boolean; create_db: boolean; create_role: boolean }[]>`
      SELECT current_database() AS database, rolsuper AS superuser, rolcreatedb AS create_db, rolcreaterole AS create_role
      FROM pg_roles WHERE rolname=current_user`;
    assert.ok(rows[0]?.database.endsWith('_test'));
    assert.equal(rows[0]?.superuser, false);
    assert.equal(rows[0]?.create_db, false);
    assert.equal(rows[0]?.create_role, false);
  });
  it('las escrituras requieren Bearer y las rutas públicas no aceptan POST', async () => {
    await request(server).post('/admin/categories').send({ name: prefix }).expect(401);
    await request(server).post('/admin/products').set('Authorization', 'Bearer wrong').send({}).expect(401);
    await request(server).post('/products').send(body).expect(404);
  });
  it('las rutas administrativas pueden deshabilitarse completamente', async () => {
    const config = app.get(ConfigService);
    config.set('MENU_ADMIN_ENABLED', false);
    await request(server).get('/admin/categories').set('Authorization', auth).expect(404);
    config.set('MENU_ADMIN_ENABLED', true);
  });
  it('solo administración edita saldos decimales y una receta conserva su versión', async () => {
    await request(server).get('/admin/ingredients').expect(401);
    await request(server).get('/ingredients').expect(404);
    const input = { name: prefix + '-arroz', unit: 'KG', quantity: null };
    const created = await request(server).post('/admin/ingredients').set('Authorization', auth).send(input).expect(201);
    const ingredientId = created.body.id as string;
    const ingredientPath = '/admin/ingredients/' + ingredientId;
    const recipePath = '/admin/recipes/' + product.id;
    try {
      assert.equal(created.body.quantity, null);
      assert.equal(created.body.lowStockThreshold, null);
      await request(server).post('/admin/ingredients').set('Authorization', auth).send({ ...input, name: input.name.toUpperCase() }).expect(409);
      await request(server).patch(ingredientPath).set('Authorization', auth).send({ ...input, quantity: '-1', version: 0 }).expect(400);
      await request(server).patch(ingredientPath).set('Authorization', auth).send({ ...input, lowStockThreshold: '-1', version: 0 }).expect(400);
      const counted = await request(server).patch(ingredientPath).set('Authorization', auth).send({ ...input, quantity: '2.375', lowStockThreshold: '0.75', version: 0 }).expect(200);
      assert.equal(counted.body.quantity, '2.375');
      assert.equal(counted.body.lowStockThreshold, '0.75');
      await request(server).patch(ingredientPath).set('Authorization', auth).send({ ...input, quantity: '1', version: 0 }).expect(409);
      const adjusted = await request(server).patch(ingredientPath).set('Authorization', auth).send({ ...input, quantity: '2', version: 1 }).expect(200);
      assert.equal(adjusted.body.lowStockThreshold, '0.75');
      const reset = await request(server).patch(ingredientPath).set('Authorization', auth).send({ ...input, quantity: '2', lowStockThreshold: null, version: 2 }).expect(200);
      assert.equal(reset.body.lowStockThreshold, null);
      assert.equal(reset.body.quantity, '2');
      await request(server).patch(recipePath).set('Authorization', auth).send({ ingredientIds: [randomUUID()], version: 0 }).expect(400);
      await request(server).patch(recipePath).set('Authorization', auth).send({ ingredientIds: [ingredientId], version: 0 }).expect(200);
      const current = await request(server).get('/admin/recipes').set('Authorization', auth).expect(200);
      assert.deepEqual(current.body.data.find((row: { productId: string }) => row.productId === product.id).ingredientIds, [ingredientId]);
      await request(server).patch(recipePath).set('Authorization', auth).send({ ingredientIds: [], version: 0 }).expect(409);
      const cleared = await request(server).patch(recipePath).set('Authorization', auth).send({ ingredientIds: [], version: 1 }).expect(200);
      assert.deepEqual(cleared.body.ingredientIds, []);
    } finally {
      await prisma.productRecipe.deleteMany({ where: { productId: product.id } });
      await prisma.ingredient.deleteMany({ where: { id: ingredientId } });
    }
  });

  it('solo lista categorías activas y respeta búsqueda y paginación', async () => {
    const response = await request(server).get('/categories').query({ q: prefix, page: 1, limit: 1 }).expect(200);
    const list = response.body as Listing;
    assert.equal(list.data[0]?.id, category.id);
    assert.equal(list.meta.total, 1);
    assert.equal(list.meta.totalPages, 1);
    const admin = await request(server).get('/admin/categories').set('Authorization', auth).query({ q: prefix }).expect(200);
    assert.equal((admin.body as Listing).meta.total, 2);
  });
  it('filtra productos por categoría y nombre sin distinguir mayúsculas, con precio PEN exacto', async () => {
    const response = await request(server).get('/products').query({ categoryId: category.id, q: prefix.toUpperCase(), limit: 1 }).expect(200);
    const list = response.body as Listing;
    assert.equal(list.meta.total, 1);
    assert.equal(list.data[0]?.id, product.id);
    assert.equal(list.data[0]?.price, '25.50');
    assert.equal(list.data[0]?.currency, 'PEN');
    const second = await request(server).get('/products').query({ categoryId: category.id, page: 2, limit: 1 }).expect(200);
    assert.deepEqual((second.body as Listing).data, []);
  });
  it('oculta productos no disponibles y los de categorías inactivas incluso por ID', async () => {
    const admin = await request(server).get('/admin/products').set('Authorization', auth).query({ q: prefix }).expect(200);
    const list = admin.body as Listing;
    assert.equal(list.meta.total, 3);
    for (const entity of list.data.filter(item => item.id !== product.id)) await request(server).get('/products/' + entity.id).expect(404);
    await request(server).get('/products/' + product.id).expect(200);
  });
  it('rechaza DTO inválidos, propiedades extra y filtros incorrectos', async () => {
    for (const query of [{ page: 0 }, { limit: 101 }, { categoryId: 'invalid' }, { q: '' }, { injected: 'field' }, { available: 'false' }]) {
      await request(server).get('/products').query(query).expect(400);
    }
    for (const change of [{ price: '0.00' }, { price: 25 }, { name: '' }, { categoryId: 'invalid' }, { preparationMinutes: 241 }, { unexpected: true }, { available: null }]) {
      await request(server).post('/admin/products').set('Authorization', auth).send({ ...body, categoryId: category.id, ...change }).expect(400);
    }
    await request(server).patch('/admin/products/' + product.id).set('Authorization', auth).send({ name: null }).expect(400);
    await request(server).get('/products/invalid').expect(400);
  });
  it('devuelve 404, 409 y 400 para ausencias, duplicados y relaciones inválidas', async () => {
    await request(server).get('/products/' + randomUUID()).expect(404);
    await request(server).get('/admin/categories/' + randomUUID()).set('Authorization', auth).expect(404);
    await request(server).post('/admin/categories').set('Authorization', auth).send({ name: category.name }).expect(409);
    await request(server).post('/admin/products').set('Authorization', auth).send({ ...body, categoryId: category.id }).expect(409);
    await request(server).post('/admin/products').set('Authorization', auth).send({ ...body, categoryId: randomUUID() }).expect(400);
    await request(server).post('/admin/categories').set('Authorization', auth).send({ name: category.name.toUpperCase() }).expect(409);
    await request(server).patch('/admin/products/' + randomUUID()).set('Authorization', auth).send({ price: '10.00' }).expect(404);
  });
  it('asocia fotos locales automáticamente solo cuando imageUrl sigue vacío',async()=>{
    const auto='/admin/products/'+product.id+'/image-auto';
    await request(server).post(auto).set('Authorization',auth).send({imageUrl:'/images/platos/lomo-saltado.png'}).expect(201);
    await request(server).post(auto).set('Authorization',auth).send({imageUrl:'/images/platos/otra.webp'}).expect(201);
    assert.equal((await prisma.product.findUniqueOrThrow({where:{id:product.id}})).imageUrl,'/images/platos/lomo-saltado.png');
    await request(server).patch('/admin/products/'+product.id).set('Authorization',auth).send({imageUrl:'/images/platos/causa-lime%C3%B1a.jpg'}).expect(200);
    await request(server).post(auto).set('Authorization',auth).send({imageUrl:'/images/platos/../../secret.png'}).expect(400);
    await request(server).patch('/admin/products/'+product.id).set('Authorization',auth).send({imageUrl:'javascript:alert(1)'}).expect(400);
  });
  it('ejecuta PATCH y archivado, actualiza marcas de tiempo y conserva productos', async () => {
    const before = await prisma.product.findUniqueOrThrow({ where: { id: product.id } });
    const response = await request(server).patch('/admin/products/' + product.id).set('Authorization', auth).send({ price: '26.10', available: false }).expect(200);
    assert.equal((response.body as Entity).price, '26.10');
    const updated = await prisma.product.findUniqueOrThrow({ where: { id: product.id } });
    assert.ok(updated.updatedAt >= before.updatedAt);
    await request(server).get('/products/' + product.id).expect(404);
    await request(server).patch('/admin/categories/' + hiddenCategory.id).set('Authorization', auth).send({ active: true, description: 'Actualizada' }).expect(200);
    await request(server).delete('/admin/products/' + product.id).set('Authorization', auth).expect(200);
    await request(server).delete('/admin/products/' + product.id).set('Authorization', auth).expect(200);
    assert.equal((await prisma.product.findUniqueOrThrow({where:{id:product.id}})).available,false);
    await request(server).delete('/admin/categories/' + category.id).set('Authorization', auth).expect(200);
    assert.equal((await prisma.category.findUniqueOrThrow({where:{id:category.id}})).active,false);
  });
  it('PostgreSQL impide precios y tiempos inválidos aunque se omita el DTO', async () => {
    await assert.rejects(prisma.product.create({ data: { categoryId: hiddenCategory.id, name: prefix + '-constraint', description: 'Demo', price: '-1.00', preparationMinutes: 10 } }));
    await assert.rejects(prisma.product.create({ data: { categoryId: hiddenCategory.id, name: prefix + '-constraint', description: 'Demo', price: '10.00', preparationMinutes: 0 } }));
  });
});
