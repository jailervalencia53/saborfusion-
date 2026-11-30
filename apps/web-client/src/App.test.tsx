import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { getProducts } from './lib/api';

// Fixtures exclusivas de pruebas; la aplicación nunca importa estos datos.
const categories = [
  { id: 'category-1', name: 'Entradas', description: null, active: true },
  { id: 'category-2', name: 'Fondos criollos', description: null, active: true },
];
const products = [
  { id: 'product-1', categoryId: 'category-2', name: 'Lomo saltado', description: 'Res con cebolla y tomate.', price: '38.00', currency: 'PEN', imageUrl: null, available: true, preparationMinutes: 25 },
  { id: 'product-2', categoryId: 'category-1', name: 'Causa limeña', description: 'Papa amarilla con relleno de pollo.', price: '20.00', currency: 'PEN', imageUrl: null, available: true, preparationMinutes: 15 },
];
const page = (data: unknown[], pageNumber = 1, total = data.length, totalPages = 1) => ({ data, meta: { page: pageNumber, limit: 8, total, totalPages } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  window.localStorage.clear();
  fetchMock = vi.fn<typeof fetch>(async input => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname === '/api/categories') return json(page(categories));
    if (url.pathname.startsWith('/api/products/')) {
      const product = products.find(item => url.pathname.endsWith('/' + item.id));
      return product ? json(product) : json({}, 404);
    }
    let data = products;
    if (url.searchParams.has('q')) data = data.filter(item => item.name.toLowerCase().includes(url.searchParams.get('q')!.toLowerCase()));
    if (url.searchParams.has('categoryId')) data = data.filter(item => item.categoryId === url.searchParams.get('categoryId'));
    return json(page(data));
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('Carta digital', () => {
  it('vuelve al inicio de los platos al terminar de cargar otra página, sin mover la carga inicial', async () => {
    const scroll = vi.fn();
    const originalScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll });
    const originalFetch = fetchMock.getMockImplementation()!;
    let finishPage!: (response: Response) => void;
    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/products') {
        if (url.searchParams.get('page') === '2') return new Promise<Response>(resolve => { finishPage = resolve; });
        return Promise.resolve(json(page([products[0]], 1, 2, 2)));
      }
      return originalFetch(input, init);
    });
    try {
      render(<App />);
      await screen.findByRole('heading', { name: 'Lomo saltado' });
      expect(scroll).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
      expect(screen.getByTestId('menu-loading')).toBeInTheDocument();
      expect(scroll).not.toHaveBeenCalled();
      finishPage(json(page([products[1]], 2, 2, 2)));
      await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));
      expect(screen.getByRole('region', { name: 'Productos de la carta' })).toHaveFocus();
      expect(scroll).toHaveBeenLastCalledWith({ block: 'start', behavior: 'smooth' });
      fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
      await waitFor(() => expect(scroll).toHaveBeenCalledTimes(2));
      expect(screen.getByRole('heading', { name: 'Lomo saltado' })).toBeInTheDocument();
    } finally {
      if (originalScroll) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScroll);
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
  });
  it('renderiza la identidad, los registros reales recibidos y el placeholder local', async () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Un viaje de sabores en cada plato');
    expect(await screen.findByRole('heading', { name: 'Lomo saltado' })).toBeInTheDocument();
    expect(screen.getByText('S/ 38.00')).toBeInTheDocument();
    expect(screen.getByAltText(/fotografía de Lomo saltado pendiente/i)).toHaveAttribute('src', '/images/menu-placeholder.svg');
    expect(screen.queryByRole('button', { name: 'Bebidas' })).not.toBeInTheDocument();
  });
  it('muestra carga mientras llega la respuesta', async () => {
    fetchMock.mockImplementation(() => new Promise<Response>(() => {}));
    render(<App />);
    expect(screen.getByTestId('menu-loading')).toBeInTheDocument();
    expect(screen.getByText('Preparando nuestra carta…')).toBeInTheDocument();
  });
  it('consulta la API al buscar por nombre', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Causa limeña' });
    await user.type(screen.getByRole('searchbox'), 'Lomo');
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes('q=Lomo'))).toBe(true));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Causa limeña' })).not.toBeInTheDocument());
    expect(await screen.findByRole('heading', { name: 'Lomo saltado' })).toBeInTheDocument();
  });
  it('filtra por los ID de categorías recibidos y permite limpiar filtros', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Entradas' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes('categoryId=category-1'))).toBe(true));
    expect(await screen.findByRole('heading', { name: 'Causa limeña' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Lomo saltado' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Entradas' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    expect(await screen.findByRole('heading', { name: 'Lomo saltado' })).toBeInTheDocument();
  });
  it('abre el detalle mediante su endpoint y devuelve el foco al cerrar con Escape', async () => {
    const user = userEvent.setup();
    render(<App />);
    const trigger = await screen.findByRole('button', { name: 'Ver detalle de Lomo saltado' });
    await user.click(trigger);
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('heading', { name: 'Lomo saltado' })).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url) === '/api/products/product-1')).toBe(true);
    expect(within(dialog).getByRole('button', { name: 'Agregar al carrito' })).toBeEnabled();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });
  it('muestra error y permite reintentar sin sustituir los datos', async () => {
    fetchMock.mockResolvedValueOnce(json(page(categories))).mockResolvedValueOnce(json({}, 503));
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'No pudimos servir la carta' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Lomo saltado' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Volver a intentar' }));
    expect(await screen.findByRole('heading', { name: 'Lomo saltado' })).toBeInTheDocument();
  });
  it('muestra un estado vacío y permite volver a la carta', async () => {
    render(<App />);
    await screen.findByRole('heading', { name: 'Lomo saltado' });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'inexistente' } });
    expect(await screen.findByRole('heading', { name: 'Un nuevo antojo por descubrir' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver toda la carta' }));
    expect(await screen.findByRole('heading', { name: 'Lomo saltado' })).toBeInTheDocument();
  });
  it('presenta el carrito vacío y el asistente disponible, sin enviar escrituras', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Abrir carrito, 0 productos' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Tu pedido empieza aquí');
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Asistente Saborfusión' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Pregunta por la carta, tu presupuesto o cómo hacer un pedido.');
    expect(fetchMock.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true);
  });
  it('guarda la indicación del asistente en el carrito cuando se agrega el plato', async () => {
    const original = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((input, init) => String(input).endsWith('/api/assistant/chat')
      ? Promise.resolve(json({
        message: 'Puedes pedir Lomo saltado con la indicación «Sin cebolla».',
        source: 'catalog', reason: 'preparation', products: [{ ...products[0], quantity: 1, priceCents: 3800, notes: 'Sin cebolla', rating: null }],
        budgetCents: null, totalCents: 0, selection: 'alternatives',
      }, 201))
      : original(input, init));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Asistente Saborfusión' }));
    const assistant = await screen.findByRole('dialog', { name: 'Asistente Saborfusión' });
    await user.type(within(assistant).getByLabelText('Tu pregunta gastronómica'), 'quiero lomo sin cebolla');
    await user.click(within(assistant).getByRole('button', { name: 'Enviar pregunta' }));
    await user.click(await within(assistant).findByRole('button', { name: 'Agregar Lomo saltado al carrito' }));
    const cart = await screen.findByRole('button', { name: 'Abrir carrito, 1 producto', hidden: true });
    await user.keyboard('{Escape}');
    await user.click(cart);
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByLabelText('Observaciones para Lomo saltado')).toHaveValue('Sin cebolla');
  });
  it('rechaza respuestas incompatibles de la API en vez de mostrarlas como platos', async () => {
    fetchMock.mockResolvedValue(json(page([{ name: 'Registro incompleto' }])));
    await expect(getProducts({ page: 1, q: '', categoryId: '' }, new AbortController().signal)).rejects.toThrow('Respuesta del menú no válida');
  });
  it('cancela consultas anteriores al cambiar el filtro', async () => {
    render(<App />);
    await screen.findByRole('heading', { name: 'Lomo saltado' });
    const firstProductRequest = fetchMock.mock.calls.find(([url]) => String(url).startsWith('/api/products?'));
    fireEvent.click(screen.getByRole('button', { name: 'Entradas' }));
    await waitFor(() => expect(firstProductRequest?.[1]?.signal?.aborted).toBe(true));
  });
});
