import 'reflect-metadata';
import assert from 'node:assert/strict';
import { Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { Body, Controller, INestApplication, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Type } from 'class-transformer';
import { IsInt } from 'class-validator';
import request from 'supertest';
import { configureApp } from '../src/configure-app';
import { environmentSchema } from '../src/config/environment';

// Este controlador existe únicamente dentro de las pruebas del ValidationPipe.
class ValidationDto {
  @Type(() => Number)
  @IsInt()
  quantity!: number;
}

@Controller('__validation')
class ValidationTestController {
  @Post()
  validate(@Body() body: ValidationDto): { quantity: number; transformed: boolean } {
    return { quantity: body.quantity, transformed: body instanceof ValidationDto };
  }
}

describe('API Gateway HTTP', () => {
  let app: INestApplication;
  let server: Server;
  const previous = { NODE_ENV: process.env.NODE_ENV, PORT: process.env.PORT, CORS_ORIGINS: process.env.CORS_ORIGINS };

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.PORT = '3000';
    process.env.CORS_ORIGINS = 'http://localhost:5173, https://restaurant.example';
    const { AppModule } = await import('../src/app.module.js');
    const module = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ValidationTestController],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    server = app.getHttpServer() as Server;
  });

  after(async () => {
    if (app) await app.close();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('GET /api/health devuelve estado, servicio y timestamp ISO actual', async () => {
    const start = Date.now();
    const response = await request(server).get('/api/health').expect(200).expect('Content-Type', /json/);
    const body = response.body as { status: string; service: string; timestamp: string };
    assert.deepEqual(Object.keys(body).sort(), ['service', 'status', 'timestamp']);
    assert.equal(body.status, 'ok');
    assert.equal(body.service, 'api-gateway');
    const timestamp = Date.parse(body.timestamp);
    assert.ok(timestamp >= start && timestamp <= Date.now());
    assert.equal(new Date(timestamp).toISOString(), body.timestamp);
  });

  it('no expone /health sin el prefijo global', async () => {
    await request(server).get('/health').expect(404);
  });

  it('permite cada origen configurado y su preflight', async () => {
    for (const origin of ['http://localhost:5173', 'https://restaurant.example']) {
      await request(server).get('/api/health').set('Origin', origin)
        .expect('Access-Control-Allow-Origin', origin).expect(200);
    }
    await request(server).options('/api/health').set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'GET')
      .expect('Access-Control-Allow-Origin', 'http://localhost:5173').expect(204);
  });

  it('omite autorización CORS para un origen ajeno', async () => {
    const response = await request(server).get('/api/health').set('Origin', 'https://untrusted.example').expect(200);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
  });

  it('transforma el cuerpo a un DTO y convierte su propiedad numérica', async () => {
    const response = await request(server).post('/api/__validation').send({ quantity: '2' }).expect(201);
    assert.deepEqual(response.body, { quantity: 2, transformed: true });
  });

  it('rechaza propiedades adicionales e inválidas', async () => {
    await request(server).post('/api/__validation').send({ quantity: 2, unexpected: true }).expect(400);
    await request(server).post('/api/__validation').send({ quantity: 'invalid' }).expect(400);
  });
});

describe('Validación del entorno', () => {
  it('aplica valores por defecto y convierte el puerto', () => {
    const defaults = environmentSchema.validate({});
    assert.equal(defaults.error, undefined);
    assert.equal(defaults.value.PORT, 3000);
    const custom = environmentSchema.validate({ PORT: '3100', CORS_ORIGINS: '' });
    assert.equal(custom.error, undefined);
    assert.equal(custom.value.PORT, 3100);
  });

  it('rechaza puertos inválidos y entornos desconocidos', () => {
    for (const PORT of ['abc', 0, 65536, 3.5]) {
      assert.ok(environmentSchema.validate({ PORT }).error);
    }
    assert.ok(environmentSchema.validate({ NODE_ENV: 'unknown' }).error);
  });

  it('rechaza comodines, rutas y protocolos distintos de HTTP(S)', () => {
    for (const CORS_ORIGINS of ['*', 'http://localhost:5173/path', 'file:///tmp', 'invalid', 'https://user:password@example.com']) {
      assert.ok(environmentSchema.validate({ CORS_ORIGINS }).error);
    }
  });
});
