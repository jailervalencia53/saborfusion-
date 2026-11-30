import { act,render,screen,waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import WaiterPanel from './waiter-panel';
import type { Order,Table } from './api';
import type { PaymentRequest } from '@/orders/api';
const {handlers,client}=vi.hoisted(()=>({handlers:new Map<string,()=>void>(),client:{connect:vi.fn(),on:vi.fn(),removeAllListeners:vi.fn(),disconnect:vi.fn()}}));
vi.mock('socket.io-client',()=>({io:()=>client}));
const tableId='11111111-1111-4111-8111-111111111111',sessionId='22222222-2222-4222-8222-222222222222',orderId='33333333-3333-4333-8333-333333333333';
const token='a'.repeat(64),key='test-waiter-access-'.repeat(3);
let table:Table;let orders:Order[];let payments:PaymentRequest[];let closeFails:boolean;let fetchMock:ReturnType<typeof vi.fn<typeof fetch>>;
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status});
function session(){return {id:sessionId,guestCount:2,openedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+3600000).toISOString()};}
function order(status:Order['status']='PENDING'):Order{return {id:orderId,diningSessionId:sessionId,status,notes:'Poco picante',createdAt:new Date().toISOString(),items:[{productId:'dish',name:'Lomo saltado',quantity:2,notes:'Sin cebolla'}]};}
beforeEach(()=>{
 localStorage.clear();sessionStorage.clear();window.history.replaceState(null,'','/mozo');handlers.clear();client.on.mockImplementation((event:string,handler:()=>void)=>{handlers.set(event,handler);});
 table={id:tableId,number:1,label:'01',capacity:4,active:true,status:'AVAILABLE',session:null};orders=[];payments=[];closeFails=false;
 fetchMock=vi.fn<typeof fetch>(async(input,init)=>{
  const url=String(input),headers=new Headers(init?.headers);
  if(url.endsWith('/auth/session')&&init?.method==='POST')return json({token,expiresAt:new Date(Date.now()+3600000).toISOString(),role:'waiter'});
  expect(headers.get('Authorization')).toBe('Bearer '+token);
  if(url.endsWith('/auth/session')&&init?.method==='DELETE')return new Response(null,{status:204});
  if(url.endsWith('/guests')&&init?.method==='PATCH'){table.session={...table.session!,guestCount:JSON.parse(String(init.body)).guestCount};return json(table.session);}
  if(url.endsWith('/sessions')&&init?.method==='POST'){table.session={...session(),guestCount:(JSON.parse(String(init.body)) as {guestCount:number}).guestCount};table.status='OCCUPIED';return json(table.session,201);}
  if(url.endsWith('/close')){if(closeFails)return json({message:'Hay pedidos pendientes por atender'},409);table.session=null;table.status='AVAILABLE';return json({status:'CLOSED'});}
  if(url.endsWith('/deliver')){orders=orders.map(value=>({...value,status:'DELIVERED'}));return json({ok:true});}
  if(url.endsWith('/confirm-cash')){payments=[];return json({ok:true});}
  if(url.endsWith('/checkouts'))return json({data:payments,next:null});
  if(url.includes('/orders'))return json({data:orders,next:null});
  if(url.endsWith('/tables'))return json({data:[table]});
  return json({data:[],next:null});
 });vi.stubGlobal('fetch',fetchMock);
});
afterEach(()=>{vi.unstubAllGlobals();window.history.replaceState(null,'','/');});
async function login(){const user=userEvent.setup();render(<WaiterPanel/>);await user.type(screen.getByLabelText('Clave de acceso del mozo'),key);await user.click(screen.getByRole('button',{name:'Ingresar'}));await screen.findByRole('heading',{name:/^Mesas$/});act(()=>handlers.get('connect')?.());await user.click(screen.getByRole('button',{name:/^Mesa 01/}));return user;}
function cashFixture():PaymentRequest{return {id:orderId,clientGrantId:tableId,idempotencyKey:orderId,diningSessionId:sessionId,method:'CASH',status:'PENDING',isDemo:true,totalCents:3030,expiresAt:new Date(Date.now()+300000).toISOString(),tableNumber:1,snapshot:{quoteHash:'f'.repeat(64),grantId:tableId,tableNumber:1,fulfillment:'DINE_IN',expiresAt:new Date(Date.now()+300000).toISOString(),items:[{productId:'dish',name:'Lomo saltado',quantity:3,notes:'Sin sal',unitPriceCents:1010,subtotalCents:3030}],totalCents:3030},receivedCents:null,changeCents:null};}
it('un pago pendiente bloquea el cierre y registra efectivo con vuelto en céntimos',async()=>{
 table.session=session();table.status='OCCUPIED';payments=[cashFixture()];const user=await login();
 const amount=await screen.findByLabelText('Efectivo recibido en soles');expect(screen.getByRole('button',{name:'Cerrar mesa'})).toBeDisabled();
 await user.clear(amount);await user.type(amount,'40,00');expect(screen.getByText('S/ 9.70')).toBeVisible();
 await user.click(screen.getByRole('button',{name:'Registrar efectivo'}));expect(fetchMock.mock.calls.some(([url])=>String(url).includes('confirm-cash'))).toBe(false);
 await user.click(screen.getByRole('button',{name:'Confirmar efectivo recibido'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Cerrar mesa'})).toBeEnabled());
 const call=fetchMock.mock.calls.find(([url])=>String(url).includes('confirm-cash'))!;expect(JSON.parse(String(call[1]?.body))).toEqual({receivedCents:4000});
});
it('no acepta efectivo insuficiente ni ofrece al mozo confirmar pagos digitales',async()=>{
 table.session=session();table.status='OCCUPIED';payments=[cashFixture(),{...cashFixture(),id:tableId,method:'DEMO_DIGITAL'}];const user=await login();
 const amount=await screen.findByLabelText('Efectivo recibido en soles');await user.clear(amount);await user.type(amount,'30.00');expect(screen.getByRole('button',{name:'Registrar efectivo'})).toBeDisabled();expect(screen.getAllByRole('button',{name:'Registrar efectivo'})).toHaveLength(1);
 expect(screen.getByText(/El cliente debe completar la simulación digital/)).toBeVisible();
});
it('usa un solo acceso y no expone configuración administrativa ni guarda claves',async()=>{await login();expect(screen.queryByRole('button',{name:/Crear mesa|Generar QR|Guardar capacidad|Autorizar cliente/})).not.toBeInTheDocument();expect(localStorage.length).toBe(0);expect(sessionStorage.length).toBe(0);expect(fetchMock.mock.calls.some(([url])=>String(url).includes('/admin/'))).toBe(false);});
it('abre la mesa con personas y cierra una visita vacía con confirmación',async()=>{const user=await login();const guests=await screen.findByLabelText('Personas en mesa 01');await user.clear(guests);await user.type(guests,'3');await user.click(screen.getByRole('button',{name:'Registrar comensales'}));expect(await screen.findByText('3 personas en esta visita')).toBeVisible();const opening=fetchMock.mock.calls.find(([url,init])=>String(url).endsWith('/sessions')&&init?.method==='POST');expect(JSON.parse(String(opening?.[1]?.body))).toEqual({guestCount:3});await user.click(screen.getByRole('button',{name:'Cerrar mesa'}));await user.click(screen.getByRole('button',{name:'Confirmar cierre de mesa'}));expect(await screen.findByRole('button',{name:'Registrar comensales'})).toBeVisible();});
it('bloquea el cierre mientras existan pedidos de la visita sin entregar',async()=>{table.session=session();table.status='OCCUPIED';orders=[order()];await login();await screen.findByText('Lomo saltado',{exact:false});expect(screen.getByRole('button',{name:'Cerrar mesa'})).toBeDisabled();expect(screen.getByText(/pedido pendiente por atender/)).toBeVisible();});
it('permite entregar un pedido listo y después cerrar su mesa',async()=>{table.session=session();table.status='OCCUPIED';orders=[order('READY')];const user=await login();await user.click(await screen.findByRole('button',{name:'Marcar entregado'}));await user.click(screen.getByRole('button',{name:'Confirmar entrega'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Cerrar mesa'})).toBeEnabled());await user.click(screen.getByRole('button',{name:'Cerrar mesa'}));await user.click(screen.getByRole('button',{name:'Confirmar cierre de mesa'}));expect(await screen.findByRole('button',{name:'Registrar comensales'})).toBeVisible();});
it('separa visitas anteriores y no permite entregar pedidos desde el historial',async()=>{table.session=session();table.status='OCCUPIED';orders=[{...order('READY'),diningSessionId:'old-visit'}];const user=await login();await user.click(await screen.findByRole('button',{name:'Pedidos anteriores (1)'}));expect(await screen.findByText('2 × Lomo saltado')).toBeVisible();expect(screen.queryByRole('button',{name:'Marcar entregado'})).not.toBeInTheDocument();expect(screen.getByRole('button',{name:'Cerrar mesa'})).toBeEnabled();});
it('un rechazo del servidor conserva la mesa abierta y muestra el motivo',async()=>{table.session=session();table.status='OCCUPIED';closeFails=true;const user=await login();await waitFor(()=>expect(screen.getByRole('button',{name:'Cerrar mesa'})).toBeEnabled());await user.click(screen.getByRole('button',{name:'Cerrar mesa'}));await user.click(screen.getByRole('button',{name:'Confirmar cierre de mesa'}));expect(await screen.findByRole('alert')).toHaveTextContent('Hay pedidos pendientes');expect(screen.queryByRole('button',{name:'Registrar comensales'})).not.toBeInTheDocument();});
it('mozo actualiza personas de una visita sin cambiar la activación del QR',async()=>{table.session=session();table.status='OCCUPIED';const user=await login();const guests=await screen.findByLabelText('Personas en mesa 01');await user.clear(guests);await user.type(guests,'4');await user.click(screen.getByRole('button',{name:'Actualizar comensales'}));expect(await screen.findByText('4 personas en esta visita')).toBeVisible();const update=fetchMock.mock.calls.find(([url,init])=>String(url).endsWith('/guests')&&init?.method==='PATCH');expect(JSON.parse(String(update?.[1]?.body))).toEqual({guestCount:4});expect(fetchMock.mock.calls.some(([url])=>String(url).includes('/qr/status'))).toBe(false);});
it('QR apagado por administración no se puede habilitar registrando personas',async()=>{table.qrActive=false;await login();expect(await screen.findByRole('button',{name:'Registrar comensales'})).toBeDisabled();expect(screen.queryByRole('switch')).toBeNull();});
it('desconectarse bloquea operaciones y al salir elimina la sesión del panel',async()=>{const user=await login();await waitFor(()=>expect(screen.getByRole('button',{name:'Registrar comensales'})).toBeEnabled());act(()=>handlers.get('disconnect')?.());expect(screen.getByRole('button',{name:'Registrar comensales'})).toBeDisabled();await user.click(screen.getByRole('button',{name:'Cerrar ventana'}));await user.click(screen.getByRole('button',{name:'Salir'}));expect(await screen.findByLabelText('Clave de acceso del mozo')).toHaveValue('');});
