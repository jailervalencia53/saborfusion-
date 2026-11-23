import { StaffHttpService, StaffProxyController } from './staff/staff.controller';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { resolve } from 'node:path';
import { environmentSchema } from './config/environment';
import { HealthController } from './health/health.controller';
import { MenuController } from './menu/menu.controller';
import { MenuHttpService } from './menu/menu-http.service';
import { TableProxyController, AdminTableProxyController } from './tables/table.controller';
import { TableHttpService } from './tables/table-http.service';
import { OrderHttpService, OrderProxyController, AdminOrderProxyController } from './orders/order.controller';
import { KitchenHttpService, KitchenProxyController } from './kitchen/kitchen.controller';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: resolve(__dirname, '../../../.env'),
      ignoreEnvFile: process.env.NODE_ENV === 'test',
      validationSchema: environmentSchema,
      validationOptions: { abortEarly: false, allowUnknown: true },
    }),
  ],
  controllers: [HealthController, MenuController, TableProxyController, AdminTableProxyController, OrderProxyController, AdminOrderProxyController, KitchenProxyController, StaffProxyController],
  providers: [MenuHttpService, TableHttpService, OrderHttpService, KitchenHttpService, StaffHttpService],
})
export class AppModule {}
