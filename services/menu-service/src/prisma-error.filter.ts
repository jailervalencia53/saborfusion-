import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common';
import { Prisma } from './generated/prisma/client';

export function prismaErrorStatus(code: string): { statusCode: number; message: string } {
  switch (code) {
    case 'P2025': return { statusCode: 404, message: 'Recurso no encontrado' };
    case 'P2002': return { statusCode: 409, message: 'Ya existe un recurso con ese nombre' };
    case 'P2003': return { statusCode: 409, message: 'La operación entra en conflicto con una relación existente' };
    case 'P2004': return { statusCode: 400, message: 'Los datos incumplen las restricciones del menú' };
    default: return { statusCode: 503, message: 'Persistencia del menú no disponible' };
  }
}

@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaErrorFilter implements ExceptionFilter {
  catch(exception: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost): void {
    const result = prismaErrorStatus(exception.code);
    host.switchToHttp().getResponse<{ status: (code: number) => { json: (body: unknown) => void } }>()
      .status(result.statusCode).json(result);
  }
}
