import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { config } from 'dotenv';
import { resolve } from 'node:path';
import Joi from 'joi';
import { databaseUrl } from './database-url';
import { AdminGuard } from './admin.guard';
import { PrismaService } from './prisma.service';
import { QrService } from './qr.service';
import { TableService } from './table.service';
import { AdminTableController, PublicTableController, StaffTablesController } from './table.controller';
import { HealthController } from './health.controller';
import { OrderingAccess, OrderingAdminController, OrderingInternalController, QrCustomerController } from './ordering.controller';

export const environmentSchema = Joi.object({
  TABLE_QR_STORAGE_KEY:Joi.string().pattern(/^[a-f0-9]{64}$/).allow('').optional(),
  NODE_ENV: Joi.string().valid('development','test','production').default('development'),
  TABLE_PORT: Joi.number().integer().min(1).max(65535).default(3002),
  TABLE_STAFF_SERVICE_KEY: Joi.string().min(32).allow('').optional(),
  TABLE_WAITER_SERVICE_KEY: Joi.string().min(32).allow('').optional(),
  TABLE_ORDER_SERVICE_KEY: Joi.string().min(32).optional(),
  TABLE_DATABASE_URL: Joi.string().uri({ scheme: ['postgresql','postgres'] }).required(),
  TABLE_ADMIN_ENABLED: Joi.boolean().default(false),
  TABLE_ADMIN_API_KEY: Joi.when('TABLE_ADMIN_ENABLED', { is: true, then: Joi.string().min(32).required(), otherwise: Joi.string().allow('').optional() }),
  DINING_SESSION_TTL_MINUTES: Joi.number().integer().min(1).max(720).default(120),
  TABLE_PUBLIC_MENU_URL: Joi.string().uri({ scheme: ['http','https'] }).custom((value: string, helpers) => {
    const url = new URL(value);
    return url.username || url.password || url.hash || url.search ? helpers.error('any.invalid') : value;
  }).default('http://127.0.0.1:5173/'),
});
if (process.env.NODE_ENV !== 'test') config({ path: resolve(__dirname, '../../../.env'), quiet: true });
@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: (environment: Record<string, unknown>) => {
    const result = environmentSchema.validate({ ...environment, TABLE_DATABASE_URL: databaseUrl() }, { abortEarly: false, allowUnknown: true });
    const writeKey=environment.TABLE_WAITER_SERVICE_KEY;
    if(writeKey&&[environment.TABLE_STAFF_SERVICE_KEY,environment.TABLE_ADMIN_API_KEY,environment.TABLE_ORDER_SERVICE_KEY].includes(writeKey))throw new Error('La credencial de escritura de mozo debe ser exclusiva');
    if (result.error) throw new Error('Configuración Table Service inválida');
    return result.value as Record<string, unknown>;
  } })],
  controllers: [AdminTableController, PublicTableController, HealthController, OrderingAdminController, OrderingInternalController, QrCustomerController, StaffTablesController],
  providers: [PrismaService, TableService, QrService, AdminGuard, OrderingAccess],
})
export class AppModule {}
