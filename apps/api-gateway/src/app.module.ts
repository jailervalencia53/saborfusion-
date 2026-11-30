import { FeedbackHttp,ReviewProxy,AttentionProxy,StaffAttentionProxy,AdminFeedbackProxy } from './feedback/feedback.controller';
import { AccountProxy,StaffAccountProxy,AdminAccountProxy } from './billing/accounts.controller';
import { StaffHttpService, StaffProxyController } from './staff/staff.controller';
import { PersonalController } from './staff/personal.controller';
import { CashierHttp,CashierProxy } from './staff/cashier.controller';
import { AdminQrController } from './admin/qr.controller';
import { AdminImagesController,MenuMediaController } from './admin/images.controller';
import { PersonalDirectory } from './admin/personal-directory';
import { PersonnelController } from './admin/personnel.controller';
import { Module } from '@nestjs/common';
import {AssistantController} from './assistant/assistant.controller';
import {AssistantService} from './assistant/assistant.service';
import {AI_SELECTOR,OllamaSelector} from './assistant/ollama.provider';
import { APP_GUARD } from '@nestjs/core';
import { AdminAuthController, AdminMenuHttp, AdminMenuProxyController } from './admin/admin.controller';
import { AdminSecurity, AdminSessionGuard, AdminStore } from './admin/admin-security';
import { ConfigModule } from '@nestjs/config';
import { resolve } from 'node:path';
import { environmentSchema } from './config/environment';
import { HealthController } from './health/health.controller';
import { MenuController } from './menu/menu.controller';
import { MenuHttpService } from './menu/menu-http.service';
import { InventoryHttp } from './menu/inventory-http.service';
import { TableProxyController, AdminTableProxyController } from './tables/table.controller';
import { TableHttpService } from './tables/table-http.service';
import { OrderHttpService, OrderProxyController, AdminOrderProxyController } from './orders/order.controller';
import { KitchenHttpService, KitchenProxyController } from './kitchen/kitchen.controller';
import { AdminSummaryProxy,BillingHttp,ClientBillingProxy,AdminBillingProxy,StaffBillingProxy } from './billing/billing.controller';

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
  controllers: [AssistantController,AdminQrController,AdminImagesController,MenuMediaController,PersonnelController,AdminSummaryProxy,CashierProxy,PersonalController,ReviewProxy,AttentionProxy,StaffAttentionProxy,AdminFeedbackProxy,AccountProxy,StaffAccountProxy,AdminAccountProxy,ClientBillingProxy,AdminBillingProxy,StaffBillingProxy,AdminAuthController, AdminMenuProxyController, HealthController, MenuController, TableProxyController, AdminTableProxyController, OrderProxyController, AdminOrderProxyController, KitchenProxyController, StaffProxyController],
  providers: [AssistantService,{provide:AI_SELECTOR,useClass:OllamaSelector},PersonalDirectory,CashierHttp,FeedbackHttp,BillingHttp,AdminStore, AdminSecurity, AdminMenuHttp, {provide:APP_GUARD,useClass:AdminSessionGuard}, MenuHttpService, InventoryHttp, TableHttpService, OrderHttpService, KitchenHttpService, StaffHttpService],
})
export class AppModule {}
