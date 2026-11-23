import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';
import type { Product } from '@/lib/api';
import { CART_STORAGE_KEY, emptyCart, persistCart } from './model';

const original: Product = { id: 'product-1', categoryId: 'category-1', name: 'Lomo saltado', description: 'Res con cebolla y tomate.', price: '0.10', currency: 'PEN', imageUrl: null, available: true, preparationMinutes: 25 };
let current: Product;
let detailStatus: number;
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const listing = (data: unknown[]) => ({ data, meta: { page: 1, limit: 6, total: data.length, totalPages: data.length ? 1 : 0 } });
const openCart = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: /^Abrir carrito,/ }));
  return screen.findByRole('dialog');
};

beforeEach(() => {
  localStorage.clear();
  current = { ...original };
  detailStatus = 200;
  fetchMock = vi.fn<typeof fetch>(async input => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname.endsWith('/categories')) return json(listing([{ id: 'category-1', name: 'Fondos criollos', description: null, active: true }]));
    if (url.pathname.includes('/products/')) return json(current, detailStatus);
    return json(listing([current]));
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('Carrito en la carta', () => {
  it('añade desde tarjeta, cambia cantidades con importes exactos, guarda notas y selecciona modalidad', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Agregar Lomo saltado al carrito' }));
    await screen.findByRole('button', { name: 'Abrir carrito, 1 producto' });
    const drawer = await openCart(user);
    await waitFor(() => expect(within(drawer).getByRole('button', { name: 'Aumentar cantidad de Lomo saltado' })).toBeEnabled());
    await user.click(within(drawer).getByRole('button', { name: 'Aumentar cantidad de Lomo saltado' }));
    await user.click(within(drawer).getByRole('button', { name: 'Aumentar cantidad de Lomo saltado' }));
    expect(drawer.querySelector('.cart-total strong')).toHaveTextContent('S/ 0.30');
    await user.click(within(drawer).getByRole('button', { name: 'Disminuir cantidad de Lomo saltado' }));
    expect(drawer.querySelector('.cart-total strong')).toHaveTextContent('S/ 0.20');
    await user.type(within(drawer).getByLabelText('Observaciones para Lomo saltado'), 'Sin cebolla, poco picante');
    await user.click(within(drawer).getByLabelText('Para llevar'));
    expect(within(drawer).getByLabelText('Para llevar')).toBeChecked();
    const stored = JSON.parse(localStorage.getItem(CART_STORAGE_KEY)!) as { items: { notes: string; quantity: number }[]; fulfillment: string };
    expect(stored.items[0]).toMatchObject({ notes: 'Sin cebolla, poco picante', quantity: 2 });
    expect(stored.fulfillment).toBe('takeaway');
    expect(within(drawer).getByRole('button', { name: 'Confirmar pedido' })).toBeDisabled();
    expect(within(drawer).getByText(/El QR identifica la mesa/)).toBeInTheDocument();
    expect(fetchMock.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true);
  });
  it('añade desde detalle y conserva el carrito al volver a montar la aplicación', async () => {
    const user = userEvent.setup();
    const first = render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Ver detalle de Lomo saltado' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('button', { name: 'Agregar al carrito' }));
    await waitFor(() => expect(within(dialog).getByRole('status')).toHaveTextContent('añadido al carrito'));
    await user.keyboard('{Escape}');
    first.unmount();
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Abrir carrito, 1 producto' })).toBeInTheDocument();
    const drawer = await openCart(user);
    expect(within(drawer).getByRole('heading', { name: 'Lomo saltado' })).toBeInTheDocument();
  });
  it('elimina productos, vacía el carrito y permite volver a la carta', async () => {
    const user = userEvent.setup();
    render(<App />);
    const add = await screen.findByRole('button', { name: 'Agregar Lomo saltado al carrito' });
    await user.click(add);
    await screen.findByRole('button', { name: 'Abrir carrito, 1 producto' });
    let drawer = await openCart(user);
    await user.click(within(drawer).getByRole('button', { name: 'Eliminar Lomo saltado' }));
    expect(within(drawer).getByRole('heading', { name: 'Una mesa por descubrir' })).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Explorar la carta' }));
    await user.click(add);
    await screen.findByRole('button', { name: 'Abrir carrito, 1 producto' });
    drawer = await openCart(user);
    await user.click(within(drawer).getByRole('button', { name: 'Vaciar carrito' }));
    expect(within(drawer).getByRole('status')).toHaveTextContent('Carrito vaciado');
    expect(drawer.querySelector('.cart-total')).not.toBeInTheDocument();
  });
  it('actualiza precio al consultar otra vez el menú y conserva cantidades y observaciones', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Agregar Lomo saltado al carrito' }));
    await screen.findByRole('button', { name: 'Abrir carrito, 1 producto' });
    current = { ...current, price: '0.20' };
    fireEvent.submit(screen.getByRole('search'));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('cambió de S/ 0.10 a S/ 0.20'));
    const drawer = await openCart(user);
    expect(drawer.querySelector('.cart-total strong')).toHaveTextContent('S/ 0.20');
    expect(within(drawer).getByRole('region', { name: 'Cambios en la carta' })).toHaveTextContent('cambió de');
  });
  it('un 404 marca el plato no disponible, lo excluye del total y bloquea añadir unidades', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Agregar Lomo saltado al carrito' }));
    await screen.findByRole('button', { name: 'Abrir carrito, 1 producto' });
    detailStatus = 404;
    const drawer = await openCart(user);
    expect(await within(drawer).findByText('No disponible · excluido del total')).toBeInTheDocument();
    expect(drawer.querySelector('.cart-total strong')).toHaveTextContent('S/ 0.00');
    expect(within(drawer).getByRole('button', { name: 'Aumentar cantidad de Lomo saltado' })).toBeDisabled();
    expect(within(drawer).getByRole('button', { name: 'Confirmar pedido' })).toBeDisabled();
  });
  it('rechaza productos no disponibles tanto en tarjeta como al revisar una tarjeta desactualizada', async () => {
    current.available = false;
    const user = userEvent.setup();
    const first = render(<App />);
    expect(await screen.findByRole('button', { name: 'Agregar Lomo saltado al carrito' })).toBeDisabled();
    first.unmount();
    current.available = true;
    render(<App />);
    const add = await screen.findByRole('button', { name: 'Agregar Lomo saltado al carrito' });
    current.available = false;
    await user.click(add);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('no se añadió'));
    expect(screen.getByRole('button', { name: 'Abrir carrito, 0 productos' })).toBeInTheDocument();
  });
  it('un fallo de red conserva el plato, muestra estado no verificado y permite reintentar', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Agregar Lomo saltado al carrito' }));
    await screen.findByRole('button', { name: 'Abrir carrito, 1 producto' });
    detailStatus = 503;
    const drawer = await openCart(user);
    expect(await within(drawer).findByText('No se pudo verificar con el menú')).toBeInTheDocument();
    expect(drawer.querySelector('.cart-total strong')).toHaveTextContent('S/ 0.10');
    expect(within(drawer).getByRole('button', { name: 'Confirmar pedido' })).toBeDisabled();
    detailStatus = 200;
    await user.click(within(drawer).getByRole('button', { name: 'Actualizar precios y disponibilidad' }));
    await waitFor(() => expect(within(drawer).getByRole('button', { name: 'Aumentar cantidad de Lomo saltado' })).toBeEnabled());
    expect(within(drawer).getByRole('button', { name: 'Confirmar pedido' })).toBeDisabled();
  });
  it('valida el almacenamiento al cargar y no confía en la disponibilidad guardada', async () => {
    const state = { ...emptyCart(), items: [{ productId: current.id, name: current.name, unitPriceCents: 10, quantity: 2, notes: 'Sin sal', available: true, verification: 'checked' as const }] };
    persistCart(localStorage, state);
    detailStatus = 404;
    const user = userEvent.setup();
    render(<App />);
    const drawer = await openCart(user);
    expect(await within(drawer).findByText('No disponible · excluido del total')).toBeInTheDocument();
    expect(within(drawer).getByLabelText('Observaciones para Lomo saltado')).toHaveValue('Sin sal');
    expect(drawer.querySelector('.cart-total strong')).toHaveTextContent('S/ 0.00');
  });
});
