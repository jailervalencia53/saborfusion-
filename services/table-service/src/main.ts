import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';
async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  await app.listen(app.get(ConfigService).getOrThrow<number>('TABLE_PORT'), '0.0.0.0');
}
void bootstrap().catch(() => { console.error('No se pudo iniciar Table Service. Revisar configuración y base exclusiva.'); process.exitCode = 1; });
