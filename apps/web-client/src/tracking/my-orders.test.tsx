import { act,render,renderHook,screen,waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach,afterEach,expect,it,vi } from 'vitest';
import { createRef } from 'react';
import { DiningProvider } from '@/dining/dining-context';
import { MyOrders } from './my-orders';
import { useMyOrders } from './use-my-orders';
import { fixture,firstId,secondId } from './fixtures.test-data';
import type { TrackedOrder } from './model';
const {handlers,client}=vi.hoisted(()=>({handlers:new Map<string,(payload?:unknown)=>void>(),client:{on:vi.fn(),emit:vi.fn(),connect:vi.fn(),disconnect:vi.fn(),removeAllListeners:vi.fn(),connected:true}}));
vi.mock('socket.io-client',()=>({io:()=>client}));
let rows:TrackedOrder[],offline:boolean,expiresAt:string;let fetchMock:ReturnType<typeof vi.fn<typeof fetch>>;
const token='a'.repeat(64);
beforeEach(()=>{
 sessionStorage.clear();localStorage.clear();window.history.replaceState(null,'','/');handlers.clear();rows=[fixture()];offline=false;expiresAt=new Date(Date.now()+600000).toISOString();
 client.on.mockImplementation((event:string,handler:(payload?:unknown)=>void)=>{handlers.set(event,handler);});client.connect.mockImplementation(()=>{handlers.get('connect')?.();handlers.get('customer.stream-status')?.({ready:true});});
 fetchMock=vi.fn<typeof fetch>(async()=>{if(offline)throw Error('offline');return new Response(JSON.stringify({data:rows,next:null,expiresAt}),{status:200});});vi.stubGlobal('fetch',fetchMock);
});
afterEach(()=>{vi.unstubAllGlobals();sessionStorage.clear();});
function view(credential=true){if(credential)sessionStorage.setItem('saborfusion.customer.v1',JSON.stringify({qrToken:'b'.repeat(64),token}));return render(<DiningProvider><MyOrders open onOpenChange={()=>{}} trigger={createRef()}/></DiningProvider>);}
async function settled(){await waitFor(()=>expect(screen.getByRole('button',{name:'Actualizar pedidos'})).toBeEnabled());}
it('sin credencial explica el QR sin consultar pedidos privados ni pedir códigos',async()=>{view(false);expect(await screen.findByRole('heading',{name:'Abre el QR de tu mesa'})).toBeVisible();expect(fetchMock).not.toHaveBeenCalled();expect(screen.queryByLabelText(/código/i)).not.toBeInTheDocument();});
it('muestra varios pedidos propios, sus notas, pago y cancelación',async()=>{
 rows=[fixture(),fixture({id:secondId,status:'CANCELLED',version:1,payment:null,history:[]})];view();expect(await screen.findByTestId('customer-order-'+firstId)).toHaveTextContent('Sin cebolla');expect(screen.getByTestId('customer-order-'+firstId)).toHaveTextContent('Total pagado');expect(screen.getByTestId('customer-order-'+secondId)).toHaveTextContent('Cancelado');expect(screen.getByTestId('customer-order-'+secondId)).toHaveTextContent('Pedido anterior');
 expect(new Headers(fetchMock.mock.calls[0]![1]?.headers).get('Authorization')).toBe('Bearer '+token);
});
it('actualiza por socket, ignora duplicados/versiones antiguas y recupera estados tras reconectar',async()=>{
 view();await screen.findByTestId('customer-order-'+firstId);await settled();
 rows=[fixture({status:'PREPARING',version:1})];const event={eventId:secondId,orderId:firstId,version:1};act(()=>handlers.get('customer.order.changed')?.(event));await waitFor(()=>expect(screen.getByTestId('customer-order-'+firstId).querySelector('.tracking-state')).toHaveTextContent('En preparación'));await settled();
 const count=fetchMock.mock.calls.length;act(()=>handlers.get('customer.order.changed')?.(event));expect(fetchMock.mock.calls.length).toBe(count);
 act(()=>handlers.get('disconnect')?.());expect(screen.getByText('Sin conexión en vivo')).toBeVisible();rows=[fixture({status:'DELIVERED',version:3})];act(()=>handlers.get('connect')?.());await waitFor(()=>expect(screen.getByTestId('customer-order-'+firstId).querySelector('.tracking-state')).toHaveTextContent('Entregado'));
});
it('una credencial vencida retira los pedidos visibles',async()=>{view();await screen.findByTestId('customer-order-'+firstId);act(()=>handlers.get('customer.expired')?.());expect(await screen.findByRole('alert')).toHaveTextContent('Tu acceso venció');expect(screen.queryByTestId('customer-order-'+firstId)).not.toBeInTheDocument();});
it('vence localmente el historial aunque no haya internet para recibir el aviso',async()=>{
 expiresAt=new Date(Date.now()+500).toISOString();view();await screen.findByTestId('customer-order-'+firstId);offline=true;act(()=>handlers.get('disconnect')?.());expect(await screen.findByRole('alert')).toHaveTextContent('Tu acceso venció');expect(screen.queryByTestId('customer-order-'+firstId)).not.toBeInTheDocument();
});
it('un fallo HTTP conserva la última información y un 401 la retira por permisos',async()=>{
 view();await screen.findByTestId('customer-order-'+firstId);await settled();offline=true;const user=userEvent.setup();await user.click(screen.getByRole('button',{name:'Actualizar pedidos'}));expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos sincronizar');expect(screen.getByTestId('customer-order-'+firstId)).toBeVisible();
 offline=false;fetchMock.mockResolvedValueOnce(new Response('{}',{status:401}));await user.click(screen.getByRole('button',{name:'Actualizar pedidos'}));expect(await screen.findByRole('alert')).toHaveTextContent('Tu acceso venció');expect(screen.queryByTestId('customer-order-'+firstId)).not.toBeInTheDocument();
});
it('cambiar credencial no mantiene datos del cliente anterior',async()=>{
 const hook=renderHook(({value})=>useMyOrders(value,true),{initialProps:{value:token}});await waitFor(()=>expect(hook.result.current.orders).toHaveLength(1));rows=[fixture({id:secondId})];hook.rerender({value:'b'.repeat(64)});expect(hook.result.current.orders).not.toContainEqual(expect.objectContaining({id:firstId}));await waitFor(()=>expect(hook.result.current.orders[0]?.id).toBe(secondId));
});
it('el sonido requiere activación manual y el estado vacío es claro',async()=>{
 rows=[];const audio=vi.fn(()=>{throw Error('disabled');});vi.stubGlobal('AudioContext',audio);view();await screen.findByRole('heading',{name:'Aún no tienes pedidos'});expect(audio).not.toHaveBeenCalled();const user=userEvent.setup();await user.click(screen.getByRole('button',{name:'Activar sonido'}));expect(audio).toHaveBeenCalledTimes(1);expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo activar el sonido');
});
