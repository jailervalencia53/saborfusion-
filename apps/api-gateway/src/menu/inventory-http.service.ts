import { BadGatewayException, HttpException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface Stock {
  productId: string;
  quantity: number | null;
  reserved: number;
  availableQuantity: number | null;
  version: number;
}

type MenuProduct = { id: string; available: boolean };
type MenuPage = { data: MenuProduct[] };

function isProduct(value: unknown): value is MenuProduct {
  return !!value && typeof value === 'object' && 'id' in value && typeof value.id === 'string' &&
    'available' in value && typeof value.available === 'boolean';
}

function isProductPage(value: unknown): value is MenuPage {
  return !!value && typeof value === 'object' && 'data' in value &&
    Array.isArray(value.data) && value.data.every(isProduct);
}

@Injectable()
export class InventoryHttp {
  constructor(private readonly config: ConfigService) {}

  async attach(payload: unknown, admin = false): Promise<unknown> {
    if (!this.config.get<string>('BILLING_ADMIN_SERVICE_KEY')) return payload;
    const page = isProductPage(payload) ? payload : null;
    const products = page?.data ?? (isProduct(payload) ? [payload] : []);
    if (!products.length) return payload;
    const rows = await this.call<Stock[]>('POST', 'lookup', { ids: products.map(product => product.id) });
    const stocks = new Map(rows.map(stock => [stock.productId, stock]));
    const data = products.map(product => {
      const stock = stocks.get(product.id);
      if (admin) return { ...product, inventory: stock };
      const availableQuantity = stock?.availableQuantity ?? null;
      return { ...product, available: product.available && availableQuantity !== 0, stockQuantity: availableQuantity };
    });
    return page ? { ...page, data } : data[0];
  }

  set(id: string, body: unknown) {
    return this.call<Stock>('PATCH', id, body);
  }

  private async call<T>(method: string, path: string, body: unknown): Promise<T> {
    try {
      const response = await fetch(new URL('/internal/inventory/' + path, this.config.getOrThrow<string>('ORDER_SERVICE_URL')), {
        method, signal: AbortSignal.timeout(5000), redirect: 'error',
        headers: {
          Authorization: 'Bearer ' + this.config.getOrThrow<string>('BILLING_ADMIN_SERVICE_KEY'),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      const payload = await response.json();
      if (response.ok) return payload as T;
      if ([400, 409].includes(response.status)) throw new HttpException(payload, response.status);
    } catch (error) {
      if (error instanceof HttpException) throw error;
    }
    throw new BadGatewayException('No se pudieron consultar las existencias.');
  }
}
