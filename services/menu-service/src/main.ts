import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  await app.listen(app.get(ConfigService).getOrThrow<number>('MENU_PORT'), '0.0.0.0');
}
void bootstrap().catch(() => {
  Logger.error('No se pudo iniciar Menu Service; revisar configuración y disponibilidad de su base de datos', undefined, 'Bootstrap');
  process.exitCode = 1;
});
