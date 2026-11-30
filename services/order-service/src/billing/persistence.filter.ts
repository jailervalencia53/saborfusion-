import { ArgumentsHost,Catch,ExceptionFilter } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
// Evita que errores del ORM impriman instantáneas o datos de destinatarios.
@Catch(Prisma.PrismaClientKnownRequestError,Prisma.PrismaClientUnknownRequestError,Prisma.PrismaClientValidationError)
export class BillingPersistenceFilter implements ExceptionFilter {
 catch(error:unknown,host:ArgumentsHost){const conflict=error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002';const status=conflict?409:503;host.switchToHttp().getResponse<{status:(code:number)=>{json:(body:unknown)=>void}}>().status(status).json({statusCode:status,message:conflict?'El pago o la clave ya corresponde a otro documento. Consulta el historial.':'No se pudo registrar el documento. Conserva la misma clave y vuelve a consultar el historial.'});}
}
