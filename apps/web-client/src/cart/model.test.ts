import { describe, expect, it } from 'vitest';
import type { Product } from '@/lib/api';
import { formatCents, MAX_PRICE_CENTS, priceToCents } from '@/lib/money';
import { CART_STORAGE_KEY, CART_TTL_MS, cartCount, cartReducer, cartTotal, emptyCart, persistCart, restoreCart } from './model';

const product = (change: Partial<Product> = {}): Product => ({ id: 'product-1', categoryId: 'category-1', name: 'Plato', description: 'Descripción', price: '0.10', currency: 'PEN', imageUrl: null, available: true, preparationMinutes: 10, ...change });
function storage() {
  const entries = new Map<string, string>();
  return { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => { entries.set(key, value); } };
}
const add = (state = emptyCart(), change: Partial<Product> = {}) => cartReducer(state, { type: 'add', product: product(change) });
it('conserva miniatura al recuperar y actualiza la imagen aunque no cambie el precio',()=>{
 const photo='/images/platos/lomo-saltado.png',store=storage();const state=add(emptyCart(),{imageUrl:photo});persistCart(store,state);expect(restoreCart(store).items[0]?.imageUrl).toBe(photo);
 const changed=cartReducer(state,{type:'sync',results:[{id:'product-1',product:product({imageUrl:'/api/media/11111111-1111-4111-8111-111111111111.webp'})}]});expect(changed.items[0]?.imageUrl).not.toBe(photo);
});

describe('Importes PEN enteros', () => {
  it('convierte decimales de una o dos cifras sin redondeos binarios', () => {
    expect(priceToCents('0.10') + priceToCents('0.20')).toBe(30);
    expect(priceToCents('25.5')).toBe(2550);
    expect(priceToCents('38')).toBe(3800);
    expect(priceToCents('99999999.99')).toBe(MAX_PRICE_CENTS);
    expect(formatCents(30)).toBe('S/ 0.30');
    expect(formatCents(123456)).toBe('S/ 1,234.56');
    expect(formatCents(0)).toBe('S/ 0.00');
  });
  it('rechaza importes ambiguos, negativos, infinitos y precisión excesiva', () => {
    for (const value of ['0', '0.00', '-1.00', 'NaN', 'Infinity', '1.001', '1e2', '100000000.00', '1,20', '', ' 10.00']) expect(() => priceToCents(value)).toThrow();
    expect(() => formatCents(1.5)).toThrow();
  });
  it('mantiene exactitud incluso en los límites permitidos del carrito', () => {
    let state = emptyCart();
    for (let index = 0; index < 50; index++) state = add(state, { id: 'product-' + index, price: '99999999.99' });
    state = { ...state, items: state.items.map(item => ({ ...item, quantity: 99 })) };
    expect(cartTotal(state.items)).toBe(49_499_999_995_050);
    expect(Number.isSafeInteger(cartTotal(state.items))).toBe(true);
    expect(cartCount(state.items)).toBe(4950);
  });
});

describe('Operaciones de carrito', () => {
  it('agrupa el mismo producto, incrementa, reduce y elimina la última unidad', () => {
    let state = add(add());
    expect(state.items).toHaveLength(1);
    expect(state.items[0]?.quantity).toBe(2);
    state = cartReducer(state, { type: 'quantity', id: 'product-1', delta: 1 });
    expect(cartTotal(state.items)).toBe(30);
    state = cartReducer(state, { type: 'quantity', id: 'product-1', delta: -1 });
    state = cartReducer(state, { type: 'quantity', id: 'product-1', delta: -1 });
    state = cartReducer(state, { type: 'quantity', id: 'product-1', delta: -1 });
    expect(state.items).toEqual([]);
  });
  it('limita unidades y platos diferentes y permite eliminar y vaciar', () => {
    let state = add();
    for (let index = 0; index < 100; index++) state = add(state);
    expect(state.items[0]?.quantity).toBe(99);
    for (let index = 2; index <= 55; index++) state = add(state, { id: 'product-' + index });
    expect(state.items).toHaveLength(50);
    state = cartReducer(state, { type: 'remove', id: 'product-1' });
    expect(state.items).toHaveLength(49);
    expect(cartReducer(state, { type: 'clear' }).items).toEqual([]);
  });
  it('conserva observaciones y modalidad al actualizar cantidades y datos del plato', () => {
    let state = cartReducer(add(), { type: 'notes', id: 'product-1', notes: 'Sin cebolla' });
    state = cartReducer(state, { type: 'fulfillment', value: 'takeaway' });
    state = add(state, { price: '0.20' });
    expect(state.items[0]?.notes).toBe('Sin cebolla');
    expect(state.items[0]?.quantity).toBe(2);
    expect(state.fulfillment).toBe('takeaway');
    expect(state.notices.join(' ')).toContain('S/ 0.10 a S/ 0.20');
    state = cartReducer(state, { type: 'notes', id: 'product-1', notes: 'a'.repeat(400) });
    expect(state.items[0]?.notes).toHaveLength(300);
  });
  it('no añade no disponibles y excluye del total los retirados por la API', () => {
    expect(add(emptyCart(), { available: false }).items).toEqual([]);
    let state = cartReducer(add(), { type: 'sync', results: [{ id: 'product-1', unavailable: true }] });
    expect(state.items[0]?.available).toBe(false);
    expect(cartTotal(state.items)).toBe(0);
    expect(cartReducer(state, { type: 'quantity', id: 'product-1', delta: 1 }).items[0]?.quantity).toBe(1);
    expect(state.notices.join(' ')).toContain('ya no está disponible');
    state = cartReducer(state, { type: 'sync', results: [{ id: 'product-1', product: product({ price: '0.20' }) }] });
    expect(cartTotal(state.items)).toBe(20);
    expect(state.notices.join(' ')).toContain('vuelve a estar disponible');
  });
  it('un error de red no equivale a agotado ni permite incrementar sin verificar', () => {
    const state = cartReducer(add(), { type: 'sync', results: [{ id: 'product-1', failed: true }] });
    expect(state.items[0]?.available).toBe(true);
    expect(state.items[0]?.verification).toBe('unverified');
    expect(cartTotal(state.items)).toBe(10);
    expect(cartReducer(state, { type: 'quantity', id: 'product-1', delta: 1 }).items[0]?.quantity).toBe(1);
  });
  it('reconciliar otros ID no elimina productos ausentes de una página o filtro', () => {
    const state = add();
    expect(cartReducer(state, { type: 'sync', results: [{ id: 'other', unavailable: true }] })).toBe(state);
  });
});

describe('Persistencia validada y temporal', () => {
  const now = 1_800_000_000_000;
  it('restaura cantidades, observaciones y modalidad pero exige nueva verificación', () => {
    const store = storage();
    let state = cartReducer(add(add()), { type: 'notes', id: 'product-1', notes: 'Sin sal' });
    state = cartReducer(state, { type: 'fulfillment', value: 'takeaway' });
    expect(persistCart(store, state, now)).toBe(true);
    const restored = restoreCart(store, now + 1000);
    expect(restored.items[0]).toMatchObject({ quantity: 2, notes: 'Sin sal', unitPriceCents: 10, verification: 'pending' });
    expect(restored.fulfillment).toBe('takeaway');
  });
  it('descarta JSON corrupto, versiones desconocidas y datos manipulados', () => {
    const store = storage();
    for (const raw of ['{', 'null', '[]', JSON.stringify({ version: 2 })]) {
      store.setItem(CART_STORAGE_KEY, raw);
      expect(restoreCart(store, now).items).toEqual([]);
    }
    const base = { version: 1, savedAt: now, fulfillment: 'dine-in', items: add().items };
    for (const change of [{ quantity: -1 }, { quantity: 100 }, { quantity: 1.5 }, { unitPriceCents: 0 }, { unitPriceCents: 1.1 }, { unitPriceCents: Number.MAX_SAFE_INTEGER }, { name: '' }, { available: 'true' }, { notes: 'x'.repeat(301) }, { productId: '../admin' }]) {
      store.setItem(CART_STORAGE_KEY, JSON.stringify({ ...base, items: [{ ...base.items[0], ...change }] }));
      expect(restoreCart(store, now).items).toEqual([]);
    }
    store.setItem(CART_STORAGE_KEY, JSON.stringify({ ...base, items: [base.items[0], base.items[0]] }));
    expect(restoreCart(store, now).items).toEqual([]);
    store.setItem(CART_STORAGE_KEY, JSON.stringify({ ...base, fulfillment: 'delivery' }));
    expect(restoreCart(store, now).items).toEqual([]);
    store.setItem(CART_STORAGE_KEY, JSON.stringify({ ...base, savedAt: now + 60001 }));
    expect(restoreCart(store, now).items).toEqual([]);
  });
  it('caduca tras 24 horas y soporta almacenamiento bloqueado o sin espacio', () => {
    const store = storage();
    persistCart(store, add(), now);
    expect(restoreCart(store, now + CART_TTL_MS + 1).items).toEqual([]);
    expect(persistCart({ setItem: () => { throw new Error('QuotaExceededError'); } }, add())).toBe(false);
    expect(restoreCart({ getItem: () => { throw new Error('SecurityError'); } }).items).toEqual([]);
  });
});

it('agrega una nota al crear la línea y protege las indicaciones que ya estaban guardadas',()=>{
 const productState=add();
 const product={id:'product-1',categoryId:'category-1',name:'Plato de prueba',description:'',price:'0.10',currency:'PEN' as const,imageUrl:null,available:true,preparationMinutes:10};
 const withNotes=cartReducer(emptyCart(),{type:'add',product,notes:'Sin cebolla'});
 expect(withNotes.items[0]).toMatchObject({quantity:1,notes:'Sin cebolla'});
 const result=cartReducer(withNotes,{type:'add',product,notes:'Sin sal',displayedPrice:'0.20'});
 expect(result.items).toEqual(withNotes.items);
 expect(result.announcement.text).toContain('El carrito usa una indicación');
 expect(cartReducer(withNotes,{type:'add',product,notes:'Sin cebolla'}).items[0]).toMatchObject({quantity:2,notes:'Sin cebolla'});
 expect(cartReducer(productState,{type:'add',product,notes:'Sin cebolla'}).items).toEqual(productState.items);
});
