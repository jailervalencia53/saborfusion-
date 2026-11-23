import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '@/App';

const token = 'a'.repeat(64);
const publicTable = { table: { number:3,label:'03',capacity:4 }, session: { status:'OPEN',expiresAt:'2030-01-01T00:00:00.000Z' }, fulfillment:'dine-in', orderingEnabled:false };
let code: number;
let session: string;
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
const json = (body: unknown,status = 200) => new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
beforeEach(() => {
  localStorage.clear(); window.history.replaceState(null,'','/'); code=200; session='OPEN';
  fetchMock=vi.fn<typeof fetch>(async input => {
    if(String(input).endsWith('/tables/resolve')) return json({...publicTable,session:{...publicTable.session,status:session}},code);
    return json({data:[],meta:{page:1,limit:6,total:0,totalPages:0}});
  }); vi.stubGlobal('fetch',fetchMock);
});
afterEach(() => { window.history.replaceState(null,'','/'); vi.unstubAllGlobals(); });
it('sin QR ignora parámetros manuales de mesa y permite explorar sin consultar sesiones', async () => {
  window.history.replaceState(null,'','/?table=99&sessionId=other'); render(<App />);
  await screen.findByText('0 platos para descubrir');
  expect(screen.queryByRole('region',{name:'Mesa identificada por QR'})).not.toBeInTheDocument();
  expect(fetchMock.mock.calls.some(([url])=>String(url).includes('/tables/resolve'))).toBe(false);
});
it('usa solo el token QR y presenta la mesa obtenida del servidor, no la de la URL', async () => {
  const user=userEvent.setup();
  window.history.replaceState(null,'','/?table=99&sessionId=wrong#qr='+token); render(<App />);
  expect(await screen.findByRole('heading',{name:'Mesa 03 · 4 personas'})).toBeInTheDocument();
  const call=fetchMock.mock.calls.find(([url])=>String(url).endsWith('/tables/resolve'))!;
  expect(JSON.parse(call[1]?.body as string)).toEqual({token});
  expect(screen.getByText(/Para consumir en mesa · Sesión activa/)).toBeInTheDocument();
  expect(localStorage.getItem('saborfusion.cart.v1')).not.toContain(token);
  await user.click(screen.getByRole('link',{name:'Descubrir la carta'}));
  expect(window.location.hash).toBe('#qr='+token);
  expect(screen.getByRole('heading',{name:'Mesa 03 · 4 personas'})).toBeInTheDocument();
});
it('QR inválido no se envía al servidor y puede descartarse para explorar normalmente', async () => {
  window.history.replaceState(null,'','/#qr=guess'); const user=userEvent.setup(); render(<App />);
  expect(await screen.findByText(/El QR no tiene un formato válido/)).toBeInTheDocument();
  expect(fetchMock.mock.calls.some(([url])=>String(url).includes('/tables/resolve'))).toBe(false);
  await user.click(screen.getByRole('button',{name:'Explorar sin mesa'}));
  expect(screen.queryByRole('region',{name:'Mesa identificada por QR'})).not.toBeInTheDocument();
});
it.each(['QR revocado','mesa inactiva'])('%s devuelve un estado seguro sin bloquear la carta',async () => {
  code=404; window.history.replaceState(null,'','/#qr='+token); render(<App />);
  expect(await screen.findByText(/Este QR ya no está disponible/)).toBeInTheDocument();
  expect(screen.getByRole('heading',{name:'Nuestra carta.'})).toBeInTheDocument();
  expect(screen.queryByRole('heading',{name:/Mesa 03/})).not.toBeInTheDocument();
});
it('muestra sesión cerrada sin reabrirla ni exponer controles de sesión al consumidor',async () => {
  session='CLOSED'; window.history.replaceState(null,'','/#qr='+token); render(<App />);
  expect(await screen.findByText(/Para consumir en mesa · Sesión cerrada/)).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Abrir sesión'})).not.toBeInTheDocument();
  expect(fetchMock.mock.calls.every(([url])=>!String(url).includes('/sessions'))).toBe(true);
});
it('el panel modifica capacidad con Bearer en memoria y no lo persiste',async () => {
  window.history.replaceState(null,'','/admin/tables');
  const key='fake-test-key-'.repeat(4);
  let capacity=4;
  fetchMock.mockImplementation(async (_url,init) => {
    expect((init?.headers as Record<string,string>).Authorization).toBe('Bearer '+key);
    if(init?.method==='PATCH') capacity=(JSON.parse(init.body as string) as {capacity:number}).capacity;
    return json(init?.method==='PATCH'?{}:{data:[{id:'test-id',number:1,label:'01',capacity,active:true,status:'AVAILABLE',qrEnabled:false,sessions:[]}]});
  });
  const user=userEvent.setup(); render(<App />);
  await user.type(screen.getByLabelText('Clave administrativa de mesas'),key);
  await user.click(screen.getByRole('button',{name:'Acceder a mesas'}));
  const input=await screen.findByLabelText('Capacidad de mesa 01');
  fireEvent.change(input,{target:{value:'8'}});
  await user.click(screen.getByRole('button',{name:'Guardar capacidad'}));
  await waitFor(()=>expect(screen.getByLabelText('Capacidad de mesa 01')).toHaveValue(8));
  expect(JSON.stringify(localStorage)).not.toContain(key);
});
