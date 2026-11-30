import { AttentionStore,CustomerAttentionController,StaffAttentionController,AdminAttentionController } from './attention';
import 'reflect-metadata';
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Header, Headers, HttpCode, HttpException, Module, Param, ParseUUIDPipe, Patch, Post, Query, ServiceUnavailableException,ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WaiterAuth } from './auth';
import { ReadyConsumer } from './consumer';
import { StaffSocket } from './socket';
import { NotificationStore } from './store';
import { closeWaiterTable,openWaiterTable,updateWaiterGuests } from './table-operations';
import { CustomerSocket,CustomerSource } from './customer-socket';
import { CustomerConsumer } from './customer-consumer';

async function upstream(service: 'TABLE' | 'ORDER', path: string, method = 'GET', body?:unknown) {
  let response: Response;
  try {
    response = await fetch(new URL(path, process.env[service + '_SERVICE_URL']!), {
      method, redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: {Authorization: 'Bearer ' + process.env[service==='TABLE'&&method!=='GET'?'TABLE_WAITER_SERVICE_KEY':service + '_STAFF_SERVICE_KEY'],...(body!==undefined?{'Content-Type':'application/json'}:{})},
      ...(body!==undefined?{body:JSON.stringify(body)}:{}),
    });
  } catch { throw new ServiceUnavailableException('El servicio de ' + (service === 'TABLE' ? 'mesas' : 'pedidos') + ' no responde'); }
  if (response.ok) return response.json();
  if (response.status === 409) {
    const payload=await response.json().catch(()=>null) as {message?:unknown}|null;
    throw new ConflictException(typeof payload?.message==='string'?payload.message:'La información cambió. Actualiza la vista.');
  }
  if (response.status === 404) throw new HttpException('Pedido no encontrado', 404);
  throw new ServiceUnavailableException('No se pudo consultar el servicio interno');
}

@Controller('staff')
class StaffController {
  constructor(private readonly auth: WaiterAuth, private readonly store: NotificationStore, private readonly socket: StaffSocket) {}
  @Get('auth/session') @Header('Cache-Control','no-store')
  session(@Headers('authorization') header?:string){const session=this.auth.bearer(header);return {id:session.id,role:session.role,expiresAt:new Date(session.expiresAt).toISOString()};}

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

  @Post('tables/:id/sessions') @Header('Cache-Control','no-store')
  async open(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown,@Headers('authorization') header?:string){
    this.auth.bearer(header);
    const result=await openWaiterTable(id,body,upstream);this.socket.tableChanged(id);return result;
  }
  @Get('tables/:id/checkouts') @Header('Cache-Control','no-store')
  checkouts(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') header?:string,@Query('after') after?:string){this.auth.bearer(header);return upstream('ORDER','/internal/staff/checkouts?'+new URLSearchParams({tableId:id,...(after?{after}:{})}));}
  @Patch('tables/:id/sessions/:sessionId/guests') @Header('Cache-Control','no-store')
  async guests(@Param('id',new ParseUUIDPipe()) id:string,@Param('sessionId',new ParseUUIDPipe()) sessionId:string,@Body() body:unknown,@Headers('authorization') header?:string){this.auth.bearer(header);const result=await updateWaiterGuests(id,sessionId,body,upstream);this.socket.tableChanged(id);return result;}
  @Post('checkouts/:id/confirm-cash') @HttpCode(200) @Header('Cache-Control','no-store')
  async cash(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown,@Headers('authorization') header?:string){
    this.auth.bearer(header);const result=await upstream('ORDER',`/internal/staff/checkouts/${id}/confirm-cash`,'POST',body) as {checkout:{tableId:string}};this.socket.tableChanged(result.checkout.tableId);return result;
  }

  @Post('tables/:id/sessions/:sessionId/close') @HttpCode(200) @Header('Cache-Control','no-store')
  async close(@Param('id',new ParseUUIDPipe()) id:string,@Param('sessionId',new ParseUUIDPipe()) sessionId:string,@Headers('authorization') header?:string){
    this.auth.bearer(header);
    const result=await closeWaiterTable(id,sessionId,upstream);this.socket.tableChanged(id);return result;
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
  @Delete('notifications/:id') @Header('Cache-Control','no-store')
  async archive(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') header?:string){this.auth.bearer(header);const result=await this.store.archive(id);this.socket.tableChanged(id);return result;}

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
    await this.store.archiveOrder(id);
    this.socket.delivered(id);
    return result;
  }
}

@Controller('health')
class HealthController {
  constructor(private readonly store: NotificationStore, private readonly consumer: ReadyConsumer,private readonly customers:CustomerConsumer) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  async health() {
    try { await this.store.ping(); } catch { throw new ServiceUnavailableException(); }
    if (!this.consumer.ready||!this.customers.ready) throw new ServiceUnavailableException('Consumidor desconectado');
    return {status: 'ok', service: 'notification-service'};
  }
}

@Module({
  controllers: [CustomerAttentionController,StaffAttentionController,AdminAttentionController,StaffController, HealthController],
  providers: [AttentionStore,WaiterAuth, NotificationStore, StaffSocket, ReadyConsumer,CustomerSource,CustomerSocket,CustomerConsumer],
})
export class NotificationModule {}

async function main() {
  const keys = ['STAFF_ACCESS_KEY', 'TABLE_STAFF_SERVICE_KEY', 'TABLE_WAITER_SERVICE_KEY', 'ORDER_STAFF_SERVICE_KEY','ORDER_NOTIFICATION_SERVICE_KEY'].map(name => process.env[name] ?? '');
  if (keys.some(key => key.length < 32 || key.length > 128) || new Set(keys).size !== keys.length) {
    throw new Error('Configura credenciales distintas para el panel y servicios internos');
  }
  const app = await NestFactory.create(NotificationModule);
  app.enableShutdownHooks();
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
  await app.listen(Number(process.env.NOTIFICATION_PORT || 3005), '0.0.0.0');
}

if(require.main===module)void main().catch(() => { console.error('Notification Service no pudo iniciar'); process.exit(1); });
