import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
async function bootstrap(){const app=await NestFactory.create(AppModule);app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));app.enableShutdownHooks();await app.listen(app.get(ConfigService).getOrThrow<number>('KITCHEN_PORT'),'0.0.0.0');}
void bootstrap();
