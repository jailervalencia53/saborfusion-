import { BadGatewayException, GatewayTimeoutException, HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
@Injectable()
export class TableHttpService {
  constructor(private readonly config: ConfigService) {}
  async request(method: string, path: string, body?: unknown, authorization?: string): Promise<unknown> {
    if (path.startsWith('/admin/') && (!authorization?.startsWith('Bearer ') || authorization.length > 256)) throw new UnauthorizedException();
    try {
      const response = await fetch(new URL(path, this.config.getOrThrow<string>('TABLE_SERVICE_URL')), {
        method, redirect: 'error', signal: AbortSignal.timeout(this.config.getOrThrow<number>('TABLE_HTTP_TIMEOUT_MS')),
        headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(authorization ? { Authorization: authorization } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      const payload: unknown = await response.json();
      if (response.ok) return payload;
      if ([400,401,403,404,409,429].includes(response.status)) throw new HttpException(payload as Record<string, unknown>, response.status);
      throw new BadGatewayException('Table Service no disponible');
    } catch (error: unknown) {
      if (error instanceof HttpException) throw error;
      if (error instanceof Error && ['TimeoutError','AbortError'].includes(error.name)) throw new GatewayTimeoutException('Table Service excedió el tiempo de espera');
      throw new BadGatewayException('No se pudo consultar Table Service');
    }
  }
}
