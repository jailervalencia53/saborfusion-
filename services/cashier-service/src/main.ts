import 'reflect-metadata';
import { BadRequestException, Body, Controller, Delete, Get, Header, Headers, Module, Param, ParseUUIDPipe, Post, Query, Req, Res, ServiceUnavailableException, UseGuards, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule,ConfigService } from '@nestjs/config';
import Joi from 'joi';
import { isUUID,IsString,MinLength,MaxLength } from 'class-validator';
import { resolve } from 'node:path';
import { CashierStore } from './store';
import { CashierAuth,CashierGuard,type CashierSession } from './auth';
import { CashierSource } from './source';
import { CashierConsumer,CashierSocket } from './realtime';
class LoginDto { @IsString() @MinLength(32) @MaxLength(128) key!:string; }
@Controller('health')
class HealthController {
 constructor(private readonly store:CashierStore,private readonly consumer:CashierConsumer){}
 @Get() async get(){await this.store.ping();if(!this.consumer.connected)throw new ServiceUnavailableException('RabbitMQ reconectando.');return {status:'ok',service:'cashier-service'};}
}
@Controller('cashier/auth/session')
class AuthController {
 constructor(private readonly auth:CashierAuth,private readonly socket:CashierSocket){}
 @Post() @Header('Cache-Control','no-store') login(@Body() body:LoginDto){return this.auth.login(body.key);}
 @Delete() @Header('Cache-Control','no-store') async logout(@Headers('authorization') header?:string){const session=await this.auth.logout(header);this.socket.revoked(session.id);return {loggedOut:true};}
}
@Controller('cashier') @UseGuards(CashierGuard)
class CashierController {
 constructor(private readonly source:CashierSource,private readonly socket:CashierSocket,private readonly consumer:CashierConsumer){}
 @Get('snapshot') @Header('Cache-Control','no-store') async snapshot(@Req() req:{cashier:CashierSession}){return {...await this.source.snapshot(req.cashier),brokerConnected:this.consumer.connected};}
 @Post(':kind/:id/settle') @Header('Cache-Control','no-store')
 async settle(@Param('kind') kind:string,@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown,@Headers('idempotency-key') key:string,@Req() req:{cashier:CashierSession}){
  if(!['checkouts','parts'].includes(kind)||!isUUID(key))throw new BadRequestException('Operación de cobro inválida.');
  const result=await this.source.command(`${kind}/${id}/settle`,req.cashier,body,key);this.socket.changed();return result;
 }
 @Post('orders/:id/deliver') async deliver(@Param('id',new ParseUUIDPipe()) id:string,@Headers('idempotency-key') key:string,@Req() req:{cashier:CashierSession}){if(!isUUID(key))throw new BadRequestException('Falta clave de reintento.');const result=await this.source.command(`orders/${id}/deliver`,req.cashier,{},key);this.socket.changed();return result;}
 @Get('documents') @Header('Cache-Control','no-store') async documents(@Query() query:Record<string,string>,@Req() req:{cashier:CashierSession}){return(await this.source.request('documents?'+new URLSearchParams(query),req.cashier)).json();}
 @Get('documents/:id') @Header('Cache-Control','no-store') async detail(@Param('id',new ParseUUIDPipe()) id:string,@Req() req:{cashier:CashierSession}){return(await this.source.request('documents/'+id,req.cashier)).json();}
 @Get('documents/:id/pdf') async pdf(@Param('id',new ParseUUIDPipe()) id:string,@Query() query:Record<string,string>,@Req() req:{cashier:CashierSession},@Res() res:{setHeader:(k:string,v:string)=>void;send:(b:Buffer)=>void}){const response=await this.source.request(`documents/${id}/pdf?`+new URLSearchParams(query),req.cashier);res.setHeader('Content-Type','application/pdf');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.send(Buffer.from(await response.arrayBuffer()));}
}
@Module({
 imports:[ConfigModule.forRoot({isGlobal:true,envFilePath:resolve(__dirname,'../../../.env'),ignoreEnvFile:process.env.NODE_ENV==='test',validationSchema:Joi.object({
  CASHIER_PORT:Joi.number().port().default(3006),CASHIER_DB_HOST:Joi.string().default('127.0.0.1'),CASHIER_DB_PORT:Joi.number().port().default(15432),CASHIER_DB_USER:Joi.string().default('cashier_service'),CASHIER_DB_PASSWORD:Joi.string().required(),CASHIER_DB_NAME:Joi.string().default('saborfusion_cashier'),
  CASHIER_ACCESS_KEY:Joi.string().min(32).required(),CASHIER_ORDER_SERVICE_KEY:Joi.string().min(32).required(),TABLE_STAFF_SERVICE_KEY:Joi.string().min(32).required(),
  ORDER_SERVICE_URL:Joi.string().uri({scheme:['http','https']}).default('http://127.0.0.1:3003'),TABLE_SERVICE_URL:Joi.string().uri({scheme:['http','https']}).default('http://127.0.0.1:3002'),CASHIER_ALLOWED_ORIGINS:Joi.string().required().custom((value:string,helpers)=>{try{if(value.split(',').some(part=>{const origin=part.trim(),url=new URL(origin);return url.origin!==origin||!['http:','https:'].includes(url.protocol);}))return helpers.error('any.invalid');return value;}catch{return helpers.error('any.invalid');}}),
  CASHIER_EXCHANGE:Joi.string().pattern(/^[a-zA-Z0-9._-]{1,100}$/).default('saborfusion.orders'),CASHIER_QUEUE_PREFIX:Joi.string().pattern(/^[a-zA-Z0-9._-]{1,100}$/).default('cashier'),
  RABBITMQ_HOST:Joi.string().default('127.0.0.1'),RABBITMQ_PORT:Joi.number().port().default(5672),RABBITMQ_USER:Joi.string().required(),RABBITMQ_PASSWORD:Joi.string().required(),RABBITMQ_VHOST:Joi.string().default('saborfusion'),
 }),validationOptions:{allowUnknown:true}})],
 controllers:[HealthController,AuthController,CashierController],providers:[CashierStore,CashierAuth,CashierGuard,CashierSource,CashierSocket,CashierConsumer],
})
export class CashierModule {}
async function bootstrap(){const app=await NestFactory.create(CashierModule);app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));app.enableShutdownHooks();await app.listen(app.get(ConfigService).getOrThrow<number>('CASHIER_PORT'),'0.0.0.0');}
if(require.main===module)void bootstrap();
