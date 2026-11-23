import 'reflect-metadata';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConfigService } from '@nestjs/config';
import { ExecutionContext, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AdminGuard } from '../src/admin.guard';
import { environmentSchema } from '../src/config/environment';
import { CreateProductDto, PaginationDto, ProductQueryDto, UpdateProductDto } from '../src/dto';
import { MenuService, productWhere } from '../src/menu.service';
import { PrismaService } from '../src/prisma.service';
import { prismaErrorStatus } from '../src/prisma-error.filter';

describe('Menu Service unitario', () => {
  it('restringe los productos públicos a disponibles y categorías activas', () => {
    const query = Object.assign(new ProductQueryDto(), { q: 'Lomo', categoryId: 'category' });
    assert.deepEqual(productWhere(query, true), { available: true, category: { active: true }, categoryId: 'category', name: { contains: 'Lomo', mode: 'insensitive' } });
    assert.equal(productWhere(new ProductQueryDto(), false).available, undefined);
  });
  it('aplica valores de paginación y rechaza límites abusivos', async () => {
    assert.deepEqual(plainToInstance(PaginationDto, {}), Object.assign(new PaginationDto(), { page: 1, limit: 20 }));
    for (const value of [{ page: 0 }, { limit: 101 }, { page: 'abc' }, { q: '  ' }]) {
      assert.ok((await validate(plainToInstance(PaginationDto, value))).length);
    }
  });
  it('exige precio decimal positivo como texto, sin pérdida de centavos', async () => {
    const base = { categoryId: '00000000-0000-4000-8000-000000000001', name: 'Plato', description: 'Descripción', preparationMinutes: 10 };
    assert.equal((await validate(plainToInstance(CreateProductDto, { ...base, price: '25.50' }))).length, 0);
    for (const price of ['0', '0.00', '-1', '1.001', '100000000.00', 25.50]) {
      assert.ok((await validate(plainToInstance(CreateProductDto, { ...base, price }))).length);
    }
  });
  it('rechaza null en campos obligatorios de PATCH y protocolos de imagen inseguros', async () => {
    for (const body of [{ name: null }, { price: null }, { available: null }, { preparationMinutes: 0 }, { imageUrl: 'javascript:alert(1)' }]) {
      assert.ok((await validate(plainToInstance(UpdateProductDto, body))).length);
    }
  });
  it('valida la activación administrativa y sus credenciales', () => {
    const base = { MENU_DATABASE_URL: 'postgresql://localhost/test' };
    assert.equal(environmentSchema.validate(base).value.MENU_ADMIN_ENABLED, false);
    assert.ok(environmentSchema.validate({ ...base, MENU_ADMIN_ENABLED: true, MENU_ADMIN_API_KEY: 'short' }).error);
    const context = (authorization?: string) => ({ switchToHttp: () => ({ getRequest: () => ({ headers: { authorization } }) }) }) as unknown as ExecutionContext;
    const key = 'a'.repeat(48);
    const guard = new AdminGuard(new ConfigService({ MENU_ADMIN_ENABLED: true, MENU_ADMIN_API_KEY: key }));
    assert.equal(guard.canActivate(context(`Bearer ${key}`)), true);
    assert.throws(() => guard.canActivate(context()), UnauthorizedException);
    assert.throws(() => guard.canActivate(context('Bearer wrong')), UnauthorizedException);
    assert.throws(() => new AdminGuard(new ConfigService({ MENU_ADMIN_ENABLED: false })).canActivate(context(`Bearer ${key}`)), NotFoundException);
  });
  it('no filtra detalles SQL en errores conocidos', () => {
    for (const [code, status] of [['P2025', 404], ['P2002', 409], ['P2003', 409], ['P2004', 400], ['unknown', 503]] as const) {
      assert.equal(prismaErrorStatus(code).statusCode, status);
    }
  });
  it('devuelve no encontrado y rechaza categorías inexistentes antes de escribir', async () => {
    const prisma = { product: { findFirst: async () => null }, category: { findUnique: async () => null } } as unknown as PrismaService;
    const menu = new MenuService(prisma);
    await assert.rejects(menu.product('missing'), NotFoundException);
    await assert.rejects(menu.category('missing'), NotFoundException);
    await assert.rejects(menu.createProduct({ categoryId: 'missing', name: 'Plato', description: 'Demo', price: '10.00', preparationMinutes: 10 }), /categoryId/);
  });
});
