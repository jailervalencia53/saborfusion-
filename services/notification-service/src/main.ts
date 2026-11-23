import 'reflect-metadata';
import { BadRequestException, Body, Controller, Delete, Get, Header, Headers, HttpCode, HttpException, Module, Param, ParseUUIDPipe, Patch, Post, Query, ServiceUnavailableException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WaiterAuth } from './auth';
import { ReadyConsumer } from './consumer';
import { StaffSocket } from './socket';
import { NotificationStore } from './store';

async function upstream(service: 'TABLE' | 'ORDER', path: string, method = 'GET') {
  let response: Response;
  try {
    response = await fetch(new URL(path, process.env[service + '_SERVICE_URL']!), {
      method, redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: {Authorization: 'Bearer ' + process.env[service + '_STAFF_SERVICE_KEY']},
    });
  } catch { throw new ServiceUnavailableException('El servicio de ' + (service === 'TABLE' ? 'mesas' : 'pedidos') + ' no responde'); }
  if (response.ok) return response.json();
  if (response.status === 409) throw new HttpException('El pedido ya cambió de estado. Actualiza la vista.', 409);
  if (response.status === 404) throw new HttpException('Pedido no encontrado', 404);
  throw new ServiceUnavailableException('No se pudo consultar el servicio interno');
}

@Controller('staff')
class StaffController {
  constructor(private readonly auth: WaiterAuth, private readonly store: NotificationStore, private readonly socket: StaffSocket) {}

  @Post('auth/session')
  @Header('Cache-Control', 'no-store')
  login(@Body() body: unknown) {
    const key = (body as {key?: unknown} | null)?.key;
    if (typeof key !== 'string' || key.length < 32 || key.length > 128) throw new BadRequestException('Introduce la clave de mozos');
    return this.auth.login(key);
  }

  @Delete('auth/session') @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  logout(@Headers('authorization') header?: string) { this.auth.logout(header); }

  @Get('tables')
  @Header('Cache-Control', 'no-store')
  tables(@Headers('authorization') header?: string) {
    this.auth.bearer(header);
    return upstream('TABLE', '/internal/staff/tables');
  }

  @Get('notifications')
  @Header('Cache-Control', 'no-store')
  notifications(@Headers('authorization') header?: string, @Query('before') before?: string) {
    this.auth.bearer(header);
    if (before !== undefined && (typeof before !== 'string' || !/^[1-9][0-9]{0,18}$/.test(before) || BigInt(before) > 9223372036854775807n)) {
      throw new BadRequestException('Cursor inválido');
    }
    return this.store.list(before);
  }

  @Get('tables/:id/orders')
  @Header('Cache-Control', 'no-store')
  orders(@Param('id', new ParseUUIDPipe()) id: string, @Headers('authorization') header?: string, @Query('after') after?: string) {
    this.auth.bearer(header);
    const query = new URLSearchParams({tableId: id, ...(typeof after === 'string' ? {after} : {})});
    return upstream('ORDER', '/internal/staff/orders?' + query);
  }

  @Patch('orders/:id/deliver')
  @Header('Cache-Control', 'no-store')
  async deliver(@Param('id', new ParseUUIDPipe()) id: string, @Headers('authorization') header?: string) {
    this.auth.bearer(header);
    const result = await upstream('ORDER', '/internal/staff/orders/' + id + '/deliver', 'PATCH');
    this.socket.delivered(id);
    return result;
  }
}

@Controller('health')
class HealthController {
  constructor(private readonly store: NotificationStore, private readonly consumer: ReadyConsumer) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  async health() {
    try { await this.store.ping(); } catch { throw new ServiceUnavailableException(); }
    if (!this.consumer.ready) throw new ServiceUnavailableException('Consumidor desconectado');
    return {status: 'ok', service: 'notification-service'};
  }
}

@Module({
  controllers: [StaffController, HealthController],
  providers: [WaiterAuth, NotificationStore, StaffSocket, ReadyConsumer],
})
class AppModule {}

async function main() {
  const keys = ['STAFF_ACCESS_KEY', 'TABLE_STAFF_SERVICE_KEY', 'ORDER_STAFF_SERVICE_KEY'].map(name => process.env[name] ?? '');
  if (keys.some(key => key.length < 32 || key.length > 128) || new Set(keys).size !== keys.length) {
    throw new Error('Configura credenciales distintas para el panel y servicios internos');
  }
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  await app.listen(Number(process.env.NOTIFICATION_PORT || 3005), '0.0.0.0');
}

void main().catch(() => { console.error('Notification Service no pudo iniciar'); process.exit(1); });
