import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { config } from 'dotenv';
import { resolve } from 'node:path';
import { environmentSchema } from './config/environment';
import { databaseUrlFromEnvironment } from './database-url';
import { AdminGuard } from './admin.guard';
import { PrismaService } from './prisma.service';
import { MenuService } from './menu.service';
import { AdminMenuController, MenuController } from './menu.controller';
import { HealthController } from './health.controller';
import { PantryController } from './pantry.controller';
import { PantryService } from './pantry.service';

if (process.env.NODE_ENV !== 'test') config({ path: resolve(__dirname, '../../../.env'), quiet: true });

@Module({
  imports: [ConfigModule.forRoot({
    isGlobal: true,
    ignoreEnvFile: true,
    validate: (environment: Record<string, unknown>) => {
      const result = environmentSchema.validate({ ...environment, MENU_DATABASE_URL: databaseUrlFromEnvironment() }, { abortEarly: false, allowUnknown: true });
      if (result.error) throw new Error(`Configuración Menu Service inválida: ${result.error.message}`);
      return result.value as Record<string, unknown>;
    },
  })],
  controllers: [MenuController, AdminMenuController, PantryController, HealthController],
  providers: [PrismaService, MenuService, PantryService, AdminGuard],
})
export class AppModule {}
