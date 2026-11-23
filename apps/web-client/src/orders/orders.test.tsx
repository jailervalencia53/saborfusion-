import { render,screen,waitFor,within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach,afterEach,it,expect,vi } from 'vitest';
import App from '@/App';
import { loadPending,savePending,type PendingOrder } from './api';
import { CART_STORAGE_KEY } from '@/cart/model';
const productId='11111111-1111-4111-8111-111111111111';
const grantId='22222222-2222-4222-8222-222222222222';
const id='33333333-3333-4333-8333-333333333333';
const token='a'.repeat(64);
const product={id:productId,categoryId:'category-1',name:'Lomo saltado',description:'Res con cebolla',price:'10.10',currency:'PEN',imageUrl:null,available:true,preparationMinutes:25};
const line={productId,name:product.name,quantity:1,notes:'',unitPriceCents:1010,subtotalCents:1010};
const quote={quoteHash:'f'.repeat(64),grantId,tableNumber:1,fulfillment:'DINE_IN',expiresAt:new Date(Date.now()+600000).toISOString(),items:[line],totalCents:1010};
const order={...quote,id,status:'PENDING',createdAt:new Date().toISOString()};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status});
let fail=false;let unavailable=false;let malformed=false;const sends:{body:unknown;key:string|null}[]=[];
const pending:PendingOrder={key:id,grantId,body:{fulfillment:'DINE_IN',quoteHash:quote.quoteHash,items:[{productId,quantity:1,notes:''}]}};
beforeEach(()=>{localStorage.clear();sessionStorage.clear();sends.length=0;fail=false;unavailable=false;malformed=false;window.history.replaceState({},'','/');vi.stubGlobal('fetch',vi.fn<typeof fetch>(async(input,init)=>{
 const url=String(input);
 if(url.endsWith('/orders/quote'))return unavailable?json({message:'Producto agotado'},409):json(quote,201);
 if(url.endsWith('/orders')){sends.push({body:JSON.parse(String(init?.body)) as unknown,key:new Headers(init?.headers).get('Idempotency-Key')});if(fail)throw new TypeError('offline');return json({order:{...order,totalCents:malformed?1:order.totalCents,idempotencyKey:sends.at(-1)!.key,clientGrantId:grantId},replayed:sends.length>1},201);}
 if(url.includes('/products/'))return json(product);
 if(url.includes('/categories'))return json({data:[{id:'category-1',name:'Fondos',active:true,description:null}],meta:{page:1,limit:100,total:1,totalPages:1}});
 return json({data:[product],meta:{page:1,limit:6,total:1,totalPages:1}});
}));});
afterEach(()=>{vi.unstubAllGlobals();sessionStorage.clear();});
async function start(){const user=userEvent.setup();render(<App/>);await user.click(await screen.findByRole('button',{name:'Agregar Lomo saltado al carrito'}));await user.click(await screen.findByRole('button',{name:'Abrir carrito, 1 producto'}));const dialog=await screen.findByRole('dialog');await user.type(within(dialog).getByLabelText('Código de cliente entregado por el personal'),token);const review=within(dialog).getByRole('button',{name:'Revisar pedido con el servidor'});await waitFor(()=>expect(review).toBeEnabled());return {user,dialog,review};}
it('valida persistencia del intento y nunca almacena el código de autorización',()=>{savePending(pending);expect(loadPending()).toEqual(pending);expect(sessionStorage.getItem('saborfusion.order.pending.v1')).not.toContain(token);sessionStorage.setItem('saborfusion.order.pending.v1','{"key":"invalid"}');expect(loadPending()).toBeNull();savePending({...pending,body:{...pending.body,items:[{productId,quantity:0,notes:''}]}});expect(loadPending()).toBeNull();});
it('solo vacía carrito después de confirmar y muestra resumen del servidor',async()=>{const {user,dialog,review}=await start();await user.click(review);const confirm=within(dialog).getByRole('button',{name:'Confirmar pedido'});await waitFor(()=>expect(confirm).toBeEnabled());expect(JSON.parse(localStorage.getItem(CART_STORAGE_KEY)!).items).toHaveLength(1);await user.click(confirm);expect(await within(dialog).findByRole('heading',{name:'Pedido guardado'})).toBeVisible();expect(within(dialog).getByText(id,{exact:true})).toBeVisible();expect(JSON.parse(localStorage.getItem(CART_STORAGE_KEY)!).items).toHaveLength(0);expect(loadPending()).toBeNull();const sent=sends[0]!.body as {items:object[]};expect(sent.items[0]).not.toHaveProperty('price');expect(sent.items[0]).not.toHaveProperty('unitPriceCents');});
it('sin randomUUID confirma por HTTP y reutiliza la misma clave si pierde la conexión',async()=>{vi.stubGlobal('crypto',{getRandomValues:crypto.getRandomValues.bind(crypto)});const {user,dialog,review}=await start();await user.click(review);fail=true;await user.click(await within(dialog).findByRole('button',{name:'Confirmar pedido'}));expect(await within(dialog).findByRole('alert')).toHaveTextContent('Sin respuesta');expect(JSON.parse(localStorage.getItem(CART_STORAGE_KEY)!).items).toHaveLength(1);expect(within(dialog).getByRole('button',{name:'Eliminar Lomo saltado'})).toBeDisabled();expect(loadPending()).not.toBeNull();fail=false;await user.click(within(dialog).getByRole('button',{name:'Reintentar mismo pedido'}));await within(dialog).findByRole('heading',{name:'Pedido guardado'});expect(sends).toHaveLength(2);expect(sends[0]?.key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);expect(sends[0]).toEqual(sends[1]);});
it('no habilita confirmación si el servidor rechaza un producto agotado',async()=>{const {user,dialog,review}=await start();unavailable=true;await user.click(review);expect(await within(dialog).findByRole('alert')).toHaveTextContent('Producto agotado');expect(within(dialog).getByRole('button',{name:'Confirmar pedido'})).toBeDisabled();expect(sends).toHaveLength(0);expect(JSON.parse(localStorage.getItem(CART_STORAGE_KEY)!).items).toHaveLength(1);});
it('una respuesta inconsistente conserva el intento y el carrito para recuperación segura',async()=>{const {user,dialog,review}=await start();await user.click(review);malformed=true;await user.click(within(dialog).getByRole('button',{name:'Confirmar pedido'}));expect(await within(dialog).findByRole('alert')).toHaveTextContent('Respuesta incompleta');expect(loadPending()).not.toBeNull();expect(JSON.parse(localStorage.getItem(CART_STORAGE_KEY)!).items).toHaveLength(1);});
