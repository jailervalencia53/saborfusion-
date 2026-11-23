import { baseUrl } from '@/lib/api';
export interface DiningContext {
  table: { number: number; label: string; capacity: number };
  session: { status: 'OPEN' | 'CLOSED' | 'EXPIRED' | 'NONE'; expiresAt?: string };
  fulfillment: 'dine-in';
  orderingEnabled: false;
}
export async function resolveQr(token: string, signal: AbortSignal): Promise<DiningContext> {
  const response = await fetch(baseUrl + '/tables/resolve', { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }), cache: 'no-store' });
  if (!response.ok) throw new Error(response.status === 404 ? 'Este QR ya no está disponible. Consulta al personal del restaurante.' : 'No pudimos verificar el QR. Puedes seguir explorando la carta.');
  const body = await response.json() as DiningContext;
  if (!body || !Number.isInteger(body.table?.number) || body.table.number < 1 || body.table.number > 999 || !Number.isInteger(body.table.capacity) || body.table.capacity < 1 || typeof body.table.label !== 'string' ||
    !['OPEN','CLOSED','EXPIRED','NONE'].includes(body.session?.status) || body.fulfillment !== 'dine-in' || body.orderingEnabled !== false) throw new Error('La identificación de mesa no es válida');
  return body;
}
export interface AdminSession { id: string; tableId: string; status: 'OPEN' | 'CLOSED' | 'EXPIRED'; openedAt: string; closedAt: string | null; expiresAt: string }
export interface AdminTable { id: string; number: number; label: string; capacity: number; active: boolean; status: 'AVAILABLE' | 'OCCUPIED' | 'OUT_OF_SERVICE'; qrEnabled: boolean; sessions: AdminSession[] }
export interface QrFiles { url: string; tableNumber: number; pngBase64: string; pdfBase64: string }
export async function adminRequest<T>(key: string, path = '', method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(baseUrl + '/admin/tables' + path, { method, redirect: 'error', signal: AbortSignal.timeout(15000), cache: 'no-store', headers: { Authorization: 'Bearer ' + key, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  if (!response.ok) throw new Error(response.status === 401 ? 'Clave administrativa incorrecta.' : response.status === 404 ? 'Administración no habilitada o recurso no encontrado.' : response.status === 409 ? 'Conflicto: revisa el número, estado o sesión de la mesa.' : 'No se pudo completar la operación de mesas.');
  return response.json() as Promise<T>;
}
