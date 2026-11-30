import { baseUrl } from '@/lib/api';
export interface DiningContext {
  table: { number: number; label: string; capacity: number };
  session: { status: 'OPEN' | 'CLOSED' | 'EXPIRED' | 'NONE'; expiresAt?: string };
  fulfillment: 'dine-in';
  orderingEnabled: false;
  qrActive?:boolean;
}
export async function resolveQr(token: string, signal: AbortSignal): Promise<DiningContext> {
  const response = await fetch(baseUrl + '/tables/resolve', { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }), cache: 'no-store' });
  if (!response.ok) throw new Error(response.status === 404 ? 'Este QR ya no está disponible. Consulta al personal del restaurante.' : 'No pudimos verificar el QR. Puedes seguir explorando la carta.');
  const body = await response.json() as DiningContext;
  if (!body || !Number.isInteger(body.table?.number) || body.table.number < 1 || body.table.number > 999 || !Number.isInteger(body.table.capacity) || body.table.capacity < 1 || typeof body.table.label !== 'string' ||
    !['OPEN','CLOSED','EXPIRED','NONE'].includes(body.session?.status) || body.fulfillment !== 'dine-in' || body.orderingEnabled !== false) throw new Error('La identificación de mesa no es válida');
  return body;
}
