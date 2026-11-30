export type Table = {
  id: string; number: number; label: string; capacity: number; active: boolean; qrActive?:boolean;
  status: 'AVAILABLE' | 'OCCUPIED' | 'OUT_OF_SERVICE';
  session: {id: string; openedAt: string; expiresAt: string;guestCount:number|null} | null;
};
export type Order = {
  id: string; diningSessionId: string; status: 'PENDING' | 'ACCEPTED' | 'PREPARING' | 'READY' | 'DELIVERED' | 'CANCELLED';
  notes: string; createdAt: string;
  items: {productId: string; name: string; quantity: number; notes: string}[];
  totalCents?:string;paidCents?:string;payments?:{method:string;amountCents:string}[];documents?:import('@/billing/api').DocumentSummary[];
};
export type ReadyNotice = {eventId: string; type: 'order.ready'; orderId: string; tableId: string; tableNumber: number; occurredAt: string};
export type Page<T> = {data: T[]; next: string | null};
export type Session = {token: string; expiresAt: string; role: 'waiter'};
import type { PaymentRequest } from '@/orders/api';
export async function getPayments(id:string,token:string,signal:AbortSignal){
  const data:PaymentRequest[]=[];let cursor:string|null=null;const seen=new Set<string>();
  do{
    const page:Page<PaymentRequest>=await request('/tables/'+id+'/checkouts'+(cursor?'?after='+encodeURIComponent(cursor):''),token,{signal});
    data.push(...page.data);cursor=page.next;
    if(cursor&&seen.has(cursor))throw new Error('No se pudieron consultar todos los pagos');
    if(cursor)seen.add(cursor);
  }while(cursor);
  return {data};
}

export class StaffError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
export const message = (error: unknown) => error instanceof Error ? error.message : 'Ocurrió un error';

export async function request<T>(path: string, token?: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch('/api/staff' + path, {
      ...init, cache: 'no-store',
      headers: {...(token ? {Authorization: 'Bearer ' + token} : {}), ...(init?.body ? {'Content-Type': 'application/json'} : {})},
    });
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new StaffError('Sin conexión con el servicio de mozos.', 0);
  }
  if (response.status === 204) return undefined as T;
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload === null) {
    throw new StaffError(typeof payload?.message === 'string' ? payload.message : 'No se pudo completar la consulta.', response.status);
  }
  return payload as T;
}

export async function getOrders(id: string, token: string, signal: AbortSignal) {
  const orders: Order[] = [];
  let cursor: string | null = null;
  do {
    const batch: Page<Order> = await request('/tables/' + id + '/orders' + (cursor ? '?after=' + cursor : ''), token, {signal});
    orders.push(...batch.data);
    cursor = batch.next;
  } while (cursor);
  return orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
