import { ArgumentsHost, Catch, ExceptionFilter, INestApplication, ValidationPipe } from '@nestjs/common';
import { Prisma } from './generated/prisma/client';
@Catch(Prisma.PrismaClientKnownRequestError)
class PrismaFilter implements ExceptionFilter {
  catch(error: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost): void {
    const statusCode = error.code === 'P2025' ? 404 : ['P2002','P2003'].includes(error.code) ? 409 : 503;
    host.switchToHttp().getResponse<{ status: (code: number) => { json: (body: unknown) => void } }>().status(statusCode).json({ statusCode, message: statusCode === 409 ? 'Conflicto con mesa o sesión existente' : statusCode === 404 ? 'Recurso no encontrado' : 'Persistencia no disponible' });
  }
}
export function configureApp(app: INestApplication): void {
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  app.useGlobalFilters(new PrismaFilter());
  app.enableShutdownHooks();
}
