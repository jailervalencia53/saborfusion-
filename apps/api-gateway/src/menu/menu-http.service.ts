import { BadGatewayException, BadRequestException, GatewayTimeoutException, HttpException, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InventoryHttp } from './inventory-http.service';

@Injectable()
export class MenuHttpService {
  constructor(private readonly config: ConfigService, @Optional() private readonly inventory?: InventoryHttp) {}

  async get(path: string, query: Record<string, unknown> = {}): Promise<unknown> {
    const url = new URL(path, this.config.getOrThrow<string>('MENU_SERVICE_URL'));
    for (const [key, value] of Object.entries(query)) {
      if (typeof value !== 'string') throw new BadRequestException('Cada filtro debe tener un único valor de texto');
      url.searchParams.set(key, value);
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(this.config.getOrThrow<number>('MENU_HTTP_TIMEOUT_MS')), redirect: 'error' });
      const body: unknown = await response.json();
      if (response.ok) return path.startsWith('/products') && this.inventory ? this.inventory.attach(body) : body;
      if ([400, 404].includes(response.status)) throw new HttpException(body as Record<string, unknown>, response.status);
      throw new BadGatewayException('Menu Service no disponible');
    } catch (error: unknown) {
      if (error instanceof HttpException) throw error;
      if (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)) throw new GatewayTimeoutException('Menu Service excedió el tiempo de espera');
      throw new BadGatewayException('No se pudo consultar Menu Service');
    }
  }
}
