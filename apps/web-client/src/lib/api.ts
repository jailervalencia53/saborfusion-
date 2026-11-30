import { formatCents, isValidPrice, priceToCents } from './money';

export interface Category {
  id: string;
  name: string;
  description: string | null;
  active: boolean;
}
export interface Product {
  stockQuantity?: number | null;
  id: string;
  categoryId: string;
  name: string;
  description: string;
  price: string;
  currency: 'PEN';
  imageUrl: string | null;
  available: boolean;
  preparationMinutes: number;
}
export interface Page<T> {
  data: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}
export interface MenuQuery { page: number; q: string; categoryId: string }

export const baseUrl = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');
export const realtimeBaseUrl = (import.meta.env.VITE_REALTIME_BASE_URL || '').replace(/\/$/, '');
export class ApiError extends Error {
  constructor(public readonly status: number, message: string) { super(message); this.name = 'ApiError'; }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
function isCategory(value: unknown): value is Category {
  return record(value) && typeof value.id === 'string' && typeof value.name === 'string' &&
    (value.description === null || typeof value.description === 'string') && typeof value.active === 'boolean';
}
function isProduct(value: unknown): value is Product {
  return record(value) && typeof value.id === 'string' && typeof value.categoryId === 'string' &&
    typeof value.name === 'string' && typeof value.description === 'string' && typeof value.price === 'string' &&
    isValidPrice(value.price) && value.currency === 'PEN' &&
    (value.imageUrl === null || typeof value.imageUrl === 'string') && typeof value.available === 'boolean' &&
    typeof value.preparationMinutes === 'number' && Number.isInteger(value.preparationMinutes) && value.preparationMinutes > 0;
}
function parsePage<T>(body: unknown, guard: (value: unknown) => value is T): Page<T> {
  if (!record(body) || !Array.isArray(body.data) || !body.data.every(guard) || !record(body.meta)) throw new Error('Respuesta del menú no válida');
  const meta = body.meta;
  for (const key of ['page', 'limit', 'total', 'totalPages']) {
    if (typeof meta[key] !== 'number' || !Number.isInteger(meta[key]) || meta[key] < 0) throw new Error('Paginación no válida');
  }
  return body as unknown as Page<T>;
}
async function get(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(baseUrl + path, { signal, cache: path.startsWith('/products') ? 'no-store' : 'default', headers: { Accept: 'application/json' } });
  if (!response.ok) throw new ApiError(response.status, response.status === 404 ? 'Este plato ya no está disponible en la carta.' : 'No pudimos consultar la carta. Inténtalo nuevamente.');
  return response.json() as Promise<unknown>;
}
export async function getCategories(signal: AbortSignal): Promise<Category[]> {
  const first = parsePage(await get('/categories?limit=100&page=1', signal), isCategory);
  const data = [...first.data];
  for (let page = 2; page <= first.meta.totalPages; page++) {
    data.push(...parsePage(await get(`/categories?limit=100&page=${page}`, signal), isCategory).data);
  }
  return data.filter(category => category.active);
}
export async function getProducts(query: MenuQuery, signal: AbortSignal): Promise<Page<Product>> {
  const params = new URLSearchParams({ page: String(query.page), limit: '8' });
  if (query.q) params.set('q', query.q);
  if (query.categoryId) params.set('categoryId', query.categoryId);
  return parsePage(await get('/products?' + params, signal), isProduct);
}
export async function getProduct(id: string, signal: AbortSignal): Promise<Product> {
  const product = await get('/products/' + encodeURIComponent(id), signal);
  if (!isProduct(product)) throw new Error('Respuesta del plato no válida');
  return product;
}
export const formatPrice = (price: string): string => formatCents(priceToCents(price));
