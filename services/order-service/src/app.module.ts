import { Controller, Get, Module, ServiceUnavailableException } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import * as Joi from 'joi';
import { resolve } from 'node:path';
import { PrismaService } from './prisma.service';
import { OrdersController, AdminOrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { UpstreamService } from './upstream.service';
import { OutboxService } from './outbox.service';
import { StaffOrdersController } from './staff.controller';
import { KitchenOrdersController, KitchenInternalGuard } from './kitchen.controller';
export const environmentSchema=Joi.object({
  NODE_ENV:Joi.string().valid('development','test','production').default('development'),
  ORDER_PORT:Joi.number().port().default(3003),
  MENU_SERVICE_URL:Joi.string().uri({scheme:['http','https']}).default('http://127.0.0.1:3001'),
  TABLE_SERVICE_URL:Joi.string().uri({scheme:['http','https']}).default('http://127.0.0.1:3002'),
  TABLE_ORDER_SERVICE_KEY:Joi.string().min(32).required(),
  ORDER_ADMIN_ENABLED:Joi.boolean().default(false),
  ORDER_MANAGER_API_KEY:Joi.when('ORDER_ADMIN_ENABLED',{is:true,then:Joi.string().min(32).required(),otherwise:Joi.string().allow('').optional()}),
  ORDER_PREPARER_API_KEY:Joi.when('ORDER_ADMIN_ENABLED',{is:true,then:Joi.string().min(32).required(),otherwise:Joi.string().allow('').optional()}),
  ORDER_DELIVERY_API_KEY:Joi.when('ORDER_ADMIN_ENABLED',{is:true,then:Joi.string().min(32).required(),otherwise:Joi.string().allow('').optional()}),
  ORDER_STAFF_SERVICE_KEY:Joi.string().min(32).allow('').optional(),
  ORDER_OUTBOX_ENABLED:Joi.boolean().default(true),
  ORDER_KITCHEN_SERVICE_KEY:Joi.string().allow('').min(32).optional(),
  RABBITMQ_HOST:Joi.string().default('127.0.0.1'),RABBITMQ_PORT:Joi.number().port().default(5672),
  RABBITMQ_USER:Joi.string().required(),RABBITMQ_PASSWORD:Joi.string().required(),RABBITMQ_VHOST:Joi.string().default('saborfusion'),
}).custom((value:Record<string,unknown>,helpers)=>{
  if(value.ORDER_ADMIN_ENABLED&&new Set([value.ORDER_MANAGER_API_KEY,value.ORDER_PREPARER_API_KEY,value.ORDER_DELIVERY_API_KEY,value.TABLE_ORDER_SERVICE_KEY]).size!==4)return helpers.error('any.invalid');
  const keys=[value.ORDER_MANAGER_API_KEY,value.ORDER_PREPARER_API_KEY,value.ORDER_DELIVERY_API_KEY,value.TABLE_ORDER_SERVICE_KEY,value.ORDER_KITCHEN_SERVICE_KEY,value.ORDER_STAFF_SERVICE_KEY].filter(key=>typeof key==='string'&&key.length>0);
  if(new Set(keys).size!==keys.length)return helpers.error('any.invalid');
  return value;
});
@Controller('health')
class HealthController {
  constructor(private readonly prisma:PrismaService,private readonly outbox:OutboxService){}
  @Get() async get(){try{await this.prisma.$queryRaw`SELECT 1`;}catch{throw new ServiceUnavailableException();}return {status:'ok',service:'order-service',timestamp:new Date().toISOString(),outbox:this.outbox.connected?'connected':'pending-or-idle'};}
}
@Module({
  imports:[ConfigModule.forRoot({isGlobal:true,envFilePath:resolve(__dirname,'../../../.env'),ignoreEnvFile:process.env.NODE_ENV==='test',validationSchema:environmentSchema,validationOptions:{allowUnknown:true,abortEarly:false}})],
  controllers:[HealthController,OrdersController,AdminOrdersController,KitchenOrdersController,StaffOrdersController],
  providers:[PrismaService,OrdersService,UpstreamService,OutboxService,KitchenInternalGuard],
})
export class AppModule{}
