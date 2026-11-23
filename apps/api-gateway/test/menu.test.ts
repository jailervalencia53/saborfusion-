import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../src/configure-app';
import { MenuController } from '../src/menu/menu.controller';
import { MenuHttpService } from '../src/menu/menu-http.service';

describe('Gateway a Menu Service mediante HTTP', () => {
  let upstream: Server;
  let app: INestApplication;
  let server: Server;
  let lastUrl = '';
  const id = '00000000-0000-4000-8000-000000000101';

  before(async () => {
    upstream = createServer((req, res) => {
      lastUrl = req.url ?? '';
      const url = new URL(lastUrl, 'http://localhost');
      res.setHeader('Content-Type', 'application/json');
      if (url.searchParams.get('q') === 'timeout') return;
      if (url.searchParams.get('q') === 'unavailable') { res.writeHead(503); res.end('{}'); return; }
      if (url.searchParams.get('q') === 'invalid') { res.writeHead(400); res.end(JSON.stringify({ message: 'Filtro inválido' })); return; }
      if (url.pathname === '/products/' + id) { res.end(JSON.stringify({ id, price: '25.50', currency: 'PEN' })); return; }
      if (url.pathname.startsWith('/products/')) { res.writeHead(404); res.end(JSON.stringify({ message: 'Producto no encontrado' })); return; }
      res.end(JSON.stringify({ data: [], meta: { total: 0, page: 1, limit: 20 } }));
    });
    await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
    const config = new ConfigService({ MENU_SERVICE_URL: `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`, MENU_HTTP_TIMEOUT_MS: 150, CORS_ORIGINS: '' });
    const module = await Test.createTestingModule({ controllers: [MenuController], providers: [MenuHttpService, { provide: ConfigService, useValue: config }] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    server = app.getHttpServer() as Server;
  });
  after(async () => {
    if (app) await app.close();
    if (upstream) {
      upstream.closeAllConnections();
      await new Promise<void>((resolve, reject) => upstream.close(error => error ? reject(error) : resolve()));
    }
  });

  it('publica las rutas GET y reenvía filtros escapados al servicio interno', async () => {
    await request(server).get('/api/categories').expect(200);
    assert.equal(lastUrl, '/categories');
    await request(server).get('/api/products').query({ q: 'Lomo & ají', page: '2', categoryId: id }).expect(200);
    const query = new URL(lastUrl, 'http://localhost').searchParams;
    assert.equal(query.get('q'), 'Lomo & ají');
    assert.equal(query.get('page'), '2');
    assert.equal(query.get('categoryId'), id);
    const response = await request(server).get('/api/products/' + id).expect(200);
    assert.equal((response.body as { price: string }).price, '25.50');
  });
  it('conserva 400 y 404 del menú', async () => {
    await request(server).get('/api/products').query({ q: 'invalid' }).expect(400);
    await request(server).get('/api/products/00000000-0000-4000-8000-000000000999').expect(404);
  });
  it('rechaza UUID incorrectos y parámetros repetidos', async () => {
    await request(server).get('/api/products/not-an-id').expect(400);
    await request(server).get('/api/products?q=a&q=b').expect(400);
  });
  it('traduce fallos del servicio a 502 y tiempos agotados a 504', async () => {
    await request(server).get('/api/products').query({ q: 'unavailable' }).expect(502);
    await request(server).get('/api/products').query({ q: 'timeout' }).expect(504);
  });
  it('no expone administración ni escrituras del menú en el Gateway', async () => {
    await request(server).post('/api/products').send({}).expect(404);
    await request(server).post('/api/admin/products').send({}).expect(404);
  });
});
