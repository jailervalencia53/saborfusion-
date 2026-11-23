import { INestApplication, ValidationPipe } from '@nestjs/common';
import { PrismaErrorFilter } from './prisma-error.filter';

export function configureApp(app: INestApplication): void {
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new PrismaErrorFilter());
  app.enableShutdownHooks();
}
