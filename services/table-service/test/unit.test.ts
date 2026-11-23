import 'reflect-metadata';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConfigService } from '@nestjs/config';
import { type ExecutionContext, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';
import { newQrToken, hashQrToken, QR_TOKEN_PATTERN, tableLabel } from '../src/security';
import { QrService } from '../src/qr.service';
import { AdminGuard } from '../src/admin.guard';
import { CreateTableDto, UpdateTableDto, ResolveQrDto } from '../src/dto';

describe('Seguridad y archivos QR', () => {
  it('genera tokens aleatorios de 256 bits y hashes distintos al token', () => {
    const tokens = Array.from({ length: 100 }, newQrToken);
    assert.equal(new Set(tokens).size, 100);
    for (const token of tokens) { assert.match(token, QR_TOKEN_PATTERN); assert.match(hashQrToken(token), QR_TOKEN_PATTERN); assert.notEqual(hashQrToken(token), token); }
    assert.equal(hashQrToken(tokens[0]!), hashQrToken(tokens[0]!));
  });
  it('genera un PNG decodificable y PDF real con la misma URL QR sin credenciales', async () => {
    const token = newQrToken();
    const qr = new QrService(new ConfigService({ TABLE_PUBLIC_MENU_URL: 'http://127.0.0.1:5173/' }));
    const files = await qr.render(1, token);
    const image = PNG.sync.read(Buffer.from(files.pngBase64, 'base64'));
    const decoded = jsQR(new Uint8ClampedArray(image.data), image.width, image.height);
    assert.equal(decoded?.data, files.url);
    assert.equal(new URLSearchParams(new URL(files.url).hash.slice(1)).get('qr'), token);
    assert.equal(new URL(files.url).search, '');
    const pdf = Buffer.from(files.pdfBase64, 'base64');
    assert.equal(pdf.subarray(0,5).toString(), '%PDF-');
    assert.ok(pdf.toString('latin1').includes('%%EOF'));
    assert.ok(pdf.length > 1000);
    assert.equal(tableLabel(1), '01');
  });
  it('falla cerrado y exige una clave Bearer verificable', () => {
    const context = (authorization?: string) => ({ switchToHttp: () => ({ getRequest: () => ({ headers: { authorization } }) }) }) as unknown as ExecutionContext;
    const key = newQrToken();
    const guard = new AdminGuard(new ConfigService({ TABLE_ADMIN_ENABLED: true, TABLE_ADMIN_API_KEY: key }));
    assert.equal(guard.canActivate(context('Bearer ' + key)), true);
    assert.throws(() => guard.canActivate(context('Bearer wrong')), UnauthorizedException);
    assert.throws(() => guard.canActivate(context()), UnauthorizedException);
    assert.throws(() => new AdminGuard(new ConfigService({ TABLE_ADMIN_ENABLED: false })).canActivate(context('Bearer ' + key)), NotFoundException);
  });
  it('valida capacidad, número, estado y formato de token sin aceptar asignación de sesión', async () => {
    assert.equal((await validate(plainToInstance(CreateTableDto, { number: 8, capacity: 8 }))).length, 0);
    for (const change of [{ capacity: 0 }, { capacity: 31 }, { number: 0 }, { number: '1' }]) assert.ok((await validate(plainToInstance(CreateTableDto, { number: 1, capacity: 4, ...change }))).length);
    assert.ok((await validate(plainToInstance(UpdateTableDto, { capacity: null }))).length);
    assert.ok((await validate(plainToInstance(UpdateTableDto, { status: 'OCCUPIED' }))).length);
    assert.ok((await validate(plainToInstance(ResolveQrDto, { token: 'guess' }))).length);
  });
});
