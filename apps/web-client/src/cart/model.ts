import type { Product } from '@/lib/api';
import { formatCents, MAX_PRICE_CENTS, priceToCents } from '@/lib/money';

export const CART_STORAGE_KEY = 'saborfusion.cart.v1';
export const CART_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_QUANTITY = 99;
export const MAX_LINES = 50;
export const MAX_NOTES = 300;
export type Fulfillment = 'dine-in' | 'takeaway';
export type Verification = 'pending' | 'checked' | 'unverified';
export interface CartLine {
  productId: string;
  imageUrl?:string|null;
  name: string;
  unitPriceCents: number;
  quantity: number;
  notes: string;
  available: boolean;
  verification: Verification;
}
export interface CartState {
  items: CartLine[];
  fulfillment: Fulfillment;
  notices: string[];
  announcement: { sequence: number; text: string };
}
export type CheckResult = { id: string; product: Product } | { id: string; unavailable: true } | { id: string; failed: true };
export type CartAction =
  | { type: 'add'; product: Product; notes?: string; displayedPrice?: string }
  | { type: 'quantity'; id: string; delta: 1 | -1 }
  | { type: 'remove'; id: string }
  | { type: 'clear' }
  | { type: 'notes'; id: string; notes: string }
  | { type: 'fulfillment'; value: Fulfillment }
  | { type: 'sync'; results: CheckResult[] }
  | { type: 'announce'; text: string }
  | { type: 'dismiss-notices' };

export function emptyCart(): CartState {
  return { items: [], fulfillment: 'dine-in', notices: [], announcement: { sequence: 0, text: '' } };
}
function announce(state: CartState, text: string): CartState {
  return { ...state, announcement: { sequence: state.announcement.sequence + 1, text } };
}
function withNotices(state: CartState, messages: string[]): CartState {
  return { ...state, notices: [...new Set([...state.notices, ...messages])].slice(-20) };
}
export function cartCount(items: CartLine[]): number { return items.reduce((sum, item) => sum + item.quantity, 0); }
export function cartTotal(items: CartLine[]): number {
  // 50 líneas × 99 unidades × precio máximo sigue por debajo de MAX_SAFE_INTEGER.
  return items.reduce((sum, item) => sum + (item.available ? item.unitPriceCents * item.quantity : 0), 0);
}

export function cartReducer(state: CartState, action: CartAction): CartState {
  switch (action.type) {
    case 'add': {
      if (!action.product.available) return announce(state, `${action.product.name} no está disponible y no se añadió.`);
      const price = priceToCents(action.product.price);
      const existing = state.items.find(item => item.productId === action.product.id);
      const notes = action.notes?.trim().slice(0, MAX_NOTES);
      if (notes && existing && notes.toLocaleLowerCase('es') !== existing.notes.trim().toLocaleLowerCase('es')) {
        return announce(state, `Ya tienes ${existing.name} en Mi pedido. El carrito usa una indicación para todas sus porciones. Revísala antes de agregar otra.`);
      }
      if (existing && existing.quantity >= MAX_QUANTITY) return announce(state, `El máximo es ${MAX_QUANTITY} unidades por plato.`);
      if (!existing && state.items.length >= MAX_LINES) return announce(state, `El carrito admite hasta ${MAX_LINES} platos distintos.`);
      const change = existing && existing.unitPriceCents !== price ? [`El precio de ${action.product.name} cambió de ${formatCents(existing.unitPriceCents)} a ${formatCents(price)}.`] : [];
      const line: CartLine = { productId: action.product.id, imageUrl:action.product.imageUrl, name: action.product.name, unitPriceCents: price, quantity: (existing?.quantity ?? 0) + 1, notes: existing?.notes ?? notes ?? '', available: true, verification: 'checked' };
      const items = existing ? state.items.map(item => item.productId === line.productId ? line : item) : [...state.items, line];
      const text = action.displayedPrice !== undefined && action.displayedPrice !== action.product.price
        ? `El precio de ${line.name} se actualizó a ${action.product.price} PEN. Se añadió al carrito con el precio vigente.`
        : `${change.join(' ')} ${line.name} añadido al carrito. Cantidad: ${line.quantity}.`.trim();
      return announce(withNotices({ ...state, items }, change), text);
    }
    case 'quantity': {
      const line = state.items.find(item => item.productId === action.id);
      if (!line) return state;
      if (action.delta > 0 && (!line.available || line.verification !== 'checked')) return announce(state, `Verifica la disponibilidad de ${line.name} antes de añadir unidades.`);
      const quantity = line.quantity + action.delta;
      if (quantity < 1) return cartReducer(state, { type: 'remove', id: action.id });
      if (quantity > MAX_QUANTITY) return announce(state, `El máximo es ${MAX_QUANTITY} unidades por plato.`);
      return announce({ ...state, items: state.items.map(item => item.productId === action.id ? { ...item, quantity } : item) }, `${line.name}: ${quantity} ${quantity === 1 ? 'unidad' : 'unidades'}.`);
    }
    case 'remove': {
      const line = state.items.find(item => item.productId === action.id);
      return line ? announce({ ...state, items: state.items.filter(item => item.productId !== action.id) }, `${line.name} eliminado del carrito.`) : state;
    }
    case 'clear': return announce({ ...state, items: [], notices: [] }, 'Carrito vaciado.');
    case 'notes': return { ...state, items: state.items.map(item => item.productId === action.id ? { ...item, notes: action.notes.slice(0, MAX_NOTES) } : item) };
    case 'fulfillment': return action.value===state.fulfillment?state:announce({ ...state, fulfillment: action.value }, action.value === 'dine-in' ? 'Modalidad: para consumir en mesa.' : 'Modalidad: para llevar.');
    case 'sync': {
      const messages: string[] = [];
      let changed = false;
      const items = state.items.map(item => {
        const result = action.results.find(entry => entry.id === item.productId);
        if (!result) return item;
        let next: CartLine;
        if ('failed' in result) {
          next = { ...item, verification: 'unverified' };
        } else if ('unavailable' in result || !result.product.available) {
          if (item.available) messages.push(`${item.name} ya no está disponible. Se excluyó del total; puedes eliminarlo del carrito.`);
          next = { ...item, available: false, verification: 'checked' };
        } else {
          const price = priceToCents(result.product.price);
          if (item.unitPriceCents !== price) messages.push(`El precio de ${result.product.name} cambió de ${formatCents(item.unitPriceCents)} a ${formatCents(price)}.`);
          if (!item.available) messages.push(`${result.product.name} vuelve a estar disponible y se incluyó en el total.`);
          next = { ...item, imageUrl:result.product.imageUrl, name: result.product.name, unitPriceCents: price, available: true, verification: 'checked' };
        }
        if (next.unitPriceCents !== item.unitPriceCents || next.available !== item.available || next.verification !== item.verification || next.name !== item.name || next.imageUrl !== item.imageUrl) changed = true;
        return next;
      });
      if (!changed) return state;
      const next = withNotices({ ...state, items }, messages);
      return messages.length ? announce(next, messages.join(' ')) : next;
    }
    case 'announce': return announce(state, action.text);
    case 'dismiss-notices': return { ...state, notices: [] };
  }
}

type StorageReader = Pick<Storage, 'getItem'>;
type StorageWriter = Pick<Storage, 'setItem'>;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
function validLine(value: unknown): value is Omit<CartLine, 'verification'> {
  if (!isObject(value)) return false;
  return typeof value.productId === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(value.productId) &&
    typeof value.name === 'string' && value.name.trim().length > 0 && value.name.length <= 150 &&
    typeof value.unitPriceCents === 'number' && Number.isSafeInteger(value.unitPriceCents) && value.unitPriceCents > 0 && value.unitPriceCents <= MAX_PRICE_CENTS &&
    typeof value.quantity === 'number' && Number.isInteger(value.quantity) && value.quantity >= 1 && value.quantity <= MAX_QUANTITY &&
    typeof value.notes === 'string' && value.notes.length <= MAX_NOTES && typeof value.available === 'boolean';
}

export function restoreCart(storage: StorageReader, now = Date.now()): CartState {
  const initial = emptyCart();
  try {
    const raw = storage.getItem(CART_STORAGE_KEY);
    if (!raw) return initial;
    if (raw.length > 100_000) throw new Error('Carrito demasiado grande');
    const stored: unknown = JSON.parse(raw);
    if (!isObject(stored) || stored.version !== 1 || typeof stored.savedAt !== 'number' || !Number.isFinite(stored.savedAt) || stored.savedAt > now + 60_000 ||
      (stored.fulfillment !== 'dine-in' && stored.fulfillment !== 'takeaway') || !Array.isArray(stored.items) || stored.items.length > MAX_LINES || !stored.items.every(validLine) || new Set(stored.items.map(item => item.productId)).size !== stored.items.length) throw new Error('Carrito inválido');
    if (now - stored.savedAt > CART_TTL_MS) return announce(initial, 'El carrito temporal venció después de 24 horas de inactividad.');
    // Nunca confiar en la disponibilidad persistida: comprobar cada ID en la API.
    const items: CartLine[] = stored.items.map(item => ({ productId: item.productId, imageUrl:typeof item.imageUrl==='string'&&item.imageUrl.length<=2048?item.imageUrl:null, name: item.name, unitPriceCents: item.unitPriceCents, quantity: item.quantity, notes: item.notes, available: item.available, verification: 'pending' }));
    return { ...initial, items, fulfillment: stored.fulfillment };
  } catch { return announce(initial, 'No se pudo recuperar el carrito guardado. Puedes empezar una nueva selección.'); }
}
export function persistCart(storage: StorageWriter, state: CartState, now = Date.now()): boolean {
  try {
    storage.setItem(CART_STORAGE_KEY, JSON.stringify({ version: 1, savedAt: now, fulfillment: state.fulfillment, items: state.items.map(({ verification: _verification, ...item }) => item) }));
    return true;
  } catch { return false; }
}
