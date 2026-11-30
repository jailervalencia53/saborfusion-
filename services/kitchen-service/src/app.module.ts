import { Controller, Get, Module, ServiceUnavailableException } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import Joi from 'joi';
import { resolve } from 'node:path';
import { PrismaService } from './prisma.service';
import { StaffAuth,StaffGuard } from './auth.service';
import { KitchenGateway } from './kitchen.gateway';
import { KitchenController,KitchenAuthController } from './kitchen.controller';
import { TicketsService } from './tickets.service';
import { OrderClient } from './order-client';
import { TableSessionsClient } from './table-sessions-client';
import { ConsumerService } from './consumer.service';
import { CustomerReceiptsController, ReceiptPublisher } from './customer-receipts';
@Controller('health')
class HealthController {
 constructor(private readonly db:PrismaService,private readonly consumer:ConsumerService,private readonly tickets:TicketsService){}
 @Get() async get(){try{await this.db.$queryRaw`SELECT 1`;}catch{throw new ServiceUnavailableException();}return {status:'ok',service:'kitchen-service',consumer:this.consumer.connected?'connected':'reconnecting',orders:this.tickets.sourceAvailable?'connected':'unavailable',timestamp:new Date().toISOString()};}
}
@Module({imports:[ConfigModule.forRoot({isGlobal:true,ignoreEnvFile:process.env.NODE_ENV==='test',envFilePath:resolve(__dirname,'../../../.env'),validationSchema:Joi.object({
 TABLE_SERVICE_URL:Joi.string().uri({scheme:['http','https']}).default('http://127.0.0.1:3002'),TABLE_STAFF_SERVICE_KEY:Joi.string().min(32).allow('').optional(),
 KITCHEN_TRACKING_SERVICE_KEY:Joi.string().min(32).allow('').optional(),KITCHEN_RECEIPT_OUTBOX_ENABLED:Joi.boolean().default(true),
 KITCHEN_PORT:Joi.number().port().default(3004),ORDER_SERVICE_URL:Joi.string().uri({scheme:['http','https']}).default('http://127.0.0.1:3003'),ORDER_KITCHEN_SERVICE_KEY:Joi.string().min(32).required(),KITCHEN_STAFF_ACCESS_KEY:Joi.string().min(32).required(),
 KITCHEN_SESSION_TTL_MINUTES:Joi.number().integer().min(1).max(720).default(480),KITCHEN_ALLOWED_ORIGINS:Joi.string().required().custom((value:string,helpers)=>{try{for(const origin of value.split(',')){const url=new URL(origin.trim());if(url.origin!==origin.trim()||!['http:','https:'].includes(url.protocol))return helpers.error('any.invalid');}return value;}catch{return helpers.error('any.invalid');}}),
 KITCHEN_CONSUMER_ENABLED:Joi.boolean().default(true),KITCHEN_SYNC_INTERVAL_MS:Joi.number().integer().min(0).max(60000).default(10000),KITCHEN_MAX_RETRIES:Joi.number().integer().min(0).max(10).default(3),KITCHEN_RETRY_DELAY_MS:Joi.number().integer().min(10).max(30000).default(2000),
 RABBITMQ_HOST:Joi.string().default('127.0.0.1'),RABBITMQ_PORT:Joi.number().port().default(5672),RABBITMQ_USER:Joi.string().required(),RABBITMQ_PASSWORD:Joi.string().required(),RABBITMQ_VHOST:Joi.string().default('saborfusion'),
 }).custom((value:Record<string,unknown>,helpers)=>value.KITCHEN_STAFF_ACCESS_KEY===value.ORDER_KITCHEN_SERVICE_KEY||(value.KITCHEN_TRACKING_SERVICE_KEY&&[value.KITCHEN_STAFF_ACCESS_KEY,value.ORDER_KITCHEN_SERVICE_KEY,value.TABLE_STAFF_SERVICE_KEY].includes(value.KITCHEN_TRACKING_SERVICE_KEY))?helpers.error('any.invalid'):value),validationOptions:{allowUnknown:true,abortEarly:false}})],controllers:[HealthController,KitchenController,KitchenAuthController,CustomerReceiptsController],providers:[PrismaService,StaffAuth,StaffGuard,KitchenGateway,OrderClient,TableSessionsClient,TicketsService,ConsumerService,ReceiptPublisher]})
export class AppModule{}
