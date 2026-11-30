import { render,screen,waitFor,within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach,afterEach,it,expect,vi } from 'vitest';
import App from '@/App';
import { loadPending,savePending,type PendingOrder,type PaymentMethod } from './api';
import { CART_STORAGE_KEY } from '@/cart/model';
const productId='11111111-1111-4111-8111-111111111111',grantId='22222222-2222-4222-8222-222222222222',id='33333333-3333-4333-8333-333333333333',paymentId='44444444-4444-4444-8444-444444444444';
const token='a'.repeat(64);
const product={id:productId,categoryId:'category-1',name:'Lomo saltado',description:'Res con cebolla',price:'10.10',currency:'PEN',imageUrl:null,available:true,preparationMinutes:25};
const line={productId,name:product.name,quantity:1,notes:'',unitPriceCents:1010,subtotalCents:1010};
const quote={quoteHash:'f'.repeat(64),grantId,tableNumber:1,fulfillment:'DINE_IN' as const,expiresAt:new Date(Date.now()+600000).toISOString(),items:[line],totalCents:1010};
const order={...quote,id,status:'PENDING',createdAt:new Date().toISOString()};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status});
const pending:PendingOrder={key:id,grantId,body:{fulfillment:'DINE_IN',quoteHash:quote.quoteHash,items:[{productId,quantity:1,notes:''}]},method:'DEMO_DIGITAL'};
let fail:boolean,unavailable:boolean,malformed:boolean,paid:boolean,cancelled:boolean,expired:boolean;
let key:string,method:PaymentMethod;let diningStatus:string;const sends:{body:unknown;key:string|null}[]=[];
function result(){return {checkout:{id:paymentId,clientGrantId:grantId,idempotencyKey:key,diningSessionId:grantId,method,status:paid?'PAID':cancelled?'CANCELLED':expired?'EXPIRED':'PENDING',isDemo:true,totalCents:1010,expiresAt:quote.expiresAt,tableNumber:1,snapshot:quote,receivedCents:null,changeCents:null},order:paid?{...order,totalCents:malformed?1:1010,idempotencyKey:key,clientGrantId:grantId}:null,replayed:false};}
beforeEach(()=>{
 localStorage.clear();sessionStorage.clear();sends.length=0;fail=false;unavailable=false;malformed=false;paid=false;cancelled=false;expired=false;key='';method='DEMO_DIGITAL';diningStatus='OPEN';window.history.replaceState({},'','/');
 vi.stubGlobal('fetch',vi.fn<typeof fetch>(async(input,init)=>{
  const url=String(input);
  if(url.includes('/documents')){const document={id:paymentId,kind:'BOLETA',label:'DEMO-BOLETA-00000001',status:'ISSUED',tableNumber:1,issuedAt:order.createdAt,totalCents:'1010',paidCents:'1010',balanceCents:'0'};if(url.startsWith('/api/documents/'))return json({...document,snapshot:{version:1,isDemo:true,receiver:null,orders:[order],lines:[{orderId:id,name:product.name,quantity:1,notes:'',source:'ORDER',unitPriceCents:'1010',subtotalCents:'1010'}],payments:[{method,amountCents:'1010',paidAt:order.createdAt}],notes:[],legacyUnverifiedCents:'0'}});return json({data:[document],options:{dniRequired:false,dniThresholdCents:'0',facturaAddressRequired:false},expiresAt:quote.expiresAt});}
  if(url.endsWith('/tables/resolve'))return json({table:{number:1,label:'01',capacity:4},session:{status:diningStatus,expiresAt:quote.expiresAt},fulfillment:'dine-in',orderingEnabled:false});
  if(url.endsWith('/tables/customer-session'))return json({grantId,tableNumber:1,fulfillment:'DINE_IN',expiresAt:quote.expiresAt});
  if(url.endsWith('/orders/quote'))return unavailable?json({message:'Producto agotado'},409):json(quote,201);
  if(url.endsWith('/orders/checkouts')){
   const body=JSON.parse(String(init?.body)) as {method:PaymentMethod};key=new Headers(init?.headers).get('Idempotency-Key')!;method=body.method;sends.push({body,key});
   if(fail)throw new TypeError('offline');return json(result(),201);
  }
  if(url.endsWith('/demo-pay')){paid=true;if(fail)throw new TypeError('offline');return json(result());}
  if(url.endsWith('/cancel')){cancelled=true;return json(result());}
  if(url.includes('/orders/checkouts/'))return json(result());
  if(url.includes('/products/'))return json(product);
  if(url.includes('/categories'))return json({data:[{id:'category-1',name:'Fondos',active:true,description:null}],meta:{page:1,limit:100,total:1,totalPages:1}});
  return json({data:[product],meta:{page:1,limit:6,total:1,totalPages:1}});
 }));
});
afterEach(()=>{vi.unstubAllGlobals();sessionStorage.clear();window.history.replaceState(null,'','/');});
async function start(qr=true){
 const user=userEvent.setup();if(qr)window.history.replaceState(null,'','/#qr='+token);render(<App/>);
 if(qr)await screen.findByText('Mesa 1 activa');
 await user.click(await screen.findByRole('button',{name:'Agregar Lomo saltado al carrito'}));await user.click(await screen.findByRole('button',{name:'Abrir carrito, 1 producto'}));
 const dialog=await screen.findByRole('dialog');
 const review=within(dialog).getByRole('button',{name:'Revisar pedido'});await waitFor(()=>expect(review).toBeEnabled());return {user,dialog,review};
}
async function begin(qr=true,cash=false){const ctx=await start(qr);await ctx.user.click(ctx.review);if(cash)await ctx.user.click(within(ctx.dialog).getByLabelText('Efectivo con el personal'));await ctx.user.click(within(ctx.dialog).getByRole('button',{name:cash?'Solicitar pago en efectivo':'Continuar al pago simulado'}));return ctx;}
it('valida persistencia del pago y conserva la clave de idempotencia sin guardar códigos en el intento',()=>{
 savePending({...pending,checkoutId:paymentId});expect(loadPending()).toEqual({...pending,checkoutId:paymentId});expect(sessionStorage.getItem('saborfusion.order.pending.v1')).not.toContain(token);
 sessionStorage.setItem('saborfusion.order.pending.v1','{"key":"invalid"}');expect(loadPending()).toBeNull();
 savePending({...pending,method:'REAL_CARD' as PaymentMethod});expect(loadPending()).toBeNull();
});
it.each([['YAPE','Yape simulado'],['PLIN','Plin simulado'],['CARD','Tarjeta simulada']] as const)(
  'el cliente puede elegir %s, recuperarlo y confirmarlo como pago simulado', async (choice,label) => {
    const {user,dialog,review}=await start();
    await user.click(review);
    await user.click(within(dialog).getByRole('radio',{name:label}));
    await user.click(within(dialog).getByRole('button',{name:'Continuar al pago simulado'}));
    await within(dialog).findByText('Método: '+label);
    expect(sends[0]?.body).toMatchObject({method:choice});
    expect(loadPending()?.method).toBe(choice);
    await user.click(within(dialog).getByRole('button',{name:'Recuperar estado del pago'}));
    const confirm = within(dialog).getByRole('button',{name:'Simular pago digital'});
    await waitFor(()=>expect(confirm).toBeEnabled());
    await user.click(confirm);
    expect(await screen.findByText('DEMO-BOLETA-00000001')).toBeVisible();
    expect(loadPending()).toBeNull();
  }
);
it('sin QR explica cómo identificar mesa y no pide código ni permite pagar',async()=>{
 const user=userEvent.setup();render(<App/>);
 await user.click(await screen.findByRole('button',{name:'Agregar Lomo saltado al carrito'}));await user.click(await screen.findByRole('button',{name:'Abrir carrito, 1 producto'}));const dialog=await screen.findByRole('dialog');
 expect(within(dialog).getByRole('heading',{name:'Escanea el QR de tu mesa'})).toBeVisible();
 expect(within(dialog).queryByLabelText('Código de cliente entregado por el personal')).not.toBeInTheDocument();expect(within(dialog).queryByLabelText('Clave de recuperación del intento anterior')).not.toBeInTheDocument();
 expect(within(dialog).queryByRole('button',{name:'Continuar al pago simulado'})).toBeNull();expect(sends).toHaveLength(0);expect(JSON.parse(localStorage.getItem(CART_STORAGE_KEY)!).items).toHaveLength(1);
});
it('mesa cerrada muestra la causa en el carrito y al comprobar una visita abierta habilita el pago sin códigos',async()=>{
 diningStatus='CLOSED';window.history.replaceState(null,'','/#qr='+token);const user=userEvent.setup();render(<App/>);
 await screen.findByText('Mesa 1 visita cerrada');await user.click(await screen.findByRole('button',{name:'Agregar Lomo saltado al carrito'}));await user.click(await screen.findByRole('button',{name:'Abrir carrito, 1 producto'}));const dialog=await screen.findByRole('dialog');
 expect(await within(dialog).findByText(/Esta visita no está activa/)).toBeVisible();expect(within(dialog).queryByRole('button',{name:'Continuar al pago simulado'})).toBeNull();
 diningStatus='OPEN';await user.click(within(dialog).getByRole('button',{name:'Comprobar mesa'}));
 await waitFor(()=>expect(within(dialog).getByRole('button',{name:'Revisar pedido'})).toBeEnabled());expect(within(dialog).queryByLabelText('Código de cliente entregado por el personal')).not.toBeInTheDocument();
});
it('conserva la recuperación de un intento antiguo sin habilitar códigos para pedidos nuevos',async()=>{
 savePending({...pending,method:undefined});render(<App/>);const user=userEvent.setup();await user.click(await screen.findByRole('button',{name:'Abrir carrito, 0 productos'}));
 expect(await screen.findByLabelText('Clave de recuperación del intento anterior')).toBeVisible();expect(loadPending()?.key).toBe(pending.key);expect(sends).toHaveLength(0);
});
it('un pago QR pendiente abierto desde el enlace general pide retomar el QR, nunca un código',async()=>{
 savePending({...pending,checkoutId:paymentId});render(<App/>);const user=userEvent.setup();await user.click(await screen.findByRole('button',{name:'Abrir carrito, 0 productos'}));
 expect(await screen.findByText(/Vuelve al QR de esta visita en la misma pestaña/)).toBeVisible();expect(screen.queryByLabelText('Clave de recuperación del intento anterior')).not.toBeInTheDocument();expect(loadPending()?.checkoutId).toBe(paymentId);expect(sends).toHaveLength(0);
});
it('no vacía el carrito al solicitar pago: espera la confirmación digital y muestra el pedido real',async()=>{
 const {user,dialog}=await begin();expect(JSON.parse(localStorage.getItem(CART_STORAGE_KEY)!).items).toHaveLength(1);expect(loadPending()?.checkoutId).toBe(paymentId);
 expect(within(dialog).getByRole('button',{name:'Eliminar Lomo saltado'})).toBeDisabled();expect(within(dialog).queryByRole('heading',{name:'Pedido guardado'})).not.toBeInTheDocument();
 await user.click(within(dialog).getByRole('button',{name:'Simular pago digital'}));expect(await screen.findByText('DEMO-BOLETA-00000001')).toBeVisible();expect(JSON.parse(localStorage.getItem(CART_STORAGE_KEY)!).items).toHaveLength(0);expect(loadPending()).toBeNull();
 const sent=sends[0]!.body as {items:object[]};expect(sent.items[0]).not.toHaveProperty('price');expect(sent.items[0]).not.toHaveProperty('unitPriceCents');
});
it('QR activo evita el formulario de códigos y conserva una credencial privada por pestaña',async()=>{
 const {user,dialog}=await begin(true);expect(within(dialog).queryByLabelText('Código de cliente entregado por el personal')).not.toBeInTheDocument();
 const credential=JSON.parse(sessionStorage.getItem('saborfusion.customer.v1')!) as {token:string};expect(credential.token).toMatch(/^[a-f0-9]{64}$/);expect(localStorage.getItem(CART_STORAGE_KEY)).not.toContain(credential.token);
 await user.click(within(dialog).getByRole('button',{name:'Simular pago digital'}));await screen.findByText('DEMO-BOLETA-00000001');
});
it('efectivo espera al mozo, sin botón para que el cliente lo marque pagado, y permite cancelar',async()=>{
 const {user,dialog}=await begin(true,true);expect(await within(dialog).findByText(/Esperando la confirmación del efectivo/)).toBeVisible();expect(within(dialog).queryByRole('button',{name:'Simular pago digital'})).not.toBeInTheDocument();
 await user.click(within(dialog).getByRole('button',{name:'Cancelar solicitud de pago'}));expect(await within(dialog).findByRole('alert')).toHaveTextContent('Solicitud cancelada');expect(JSON.parse(localStorage.getItem(CART_STORAGE_KEY)!).items).toHaveLength(1);expect(loadPending()).toBeNull();
});
it('una respuesta digital perdida recupera el pago confirmado sin repetir ni borrar el carrito antes',async()=>{
 const {user,dialog}=await begin();fail=true;await user.click(within(dialog).getByRole('button',{name:'Simular pago digital'}));expect(await within(dialog).findByRole('alert')).toHaveTextContent('Sin respuesta');expect(loadPending()).not.toBeNull();expect(JSON.parse(localStorage.getItem(CART_STORAGE_KEY)!).items).toHaveLength(1);
 fail=false;await user.click(within(dialog).getByRole('button',{name:'Recuperar estado del pago'}));await screen.findByText('DEMO-BOLETA-00000001');expect(sends).toHaveLength(1);
});
it('sin randomUUID conserva el intento cuando la creación del pago pierde su respuesta',async()=>{
 vi.stubGlobal('crypto',{getRandomValues:crypto.getRandomValues.bind(crypto)});const {user,dialog,review}=await start();await user.click(review);fail=true;
 await user.click(within(dialog).getByRole('button',{name:'Continuar al pago simulado'}));expect(await within(dialog).findByRole('alert')).toHaveTextContent('Sin respuesta');fail=false;
 await user.click(within(dialog).getByRole('button',{name:'Recuperar estado del pago'}));await within(dialog).findByRole('button',{name:'Simular pago digital'});expect(sends).toHaveLength(2);expect(sends[0]).toEqual(sends[1]);expect(sends[0]?.key).toMatch(/^[a-f0-9-]{36}$/);
});
it('un producto agotado impide iniciar pagos',async()=>{
 const {user,dialog,review}=await start();unavailable=true;await user.click(review);expect(await within(dialog).findByRole('alert')).toHaveTextContent('Producto agotado');expect(within(dialog).queryByRole('button',{name:'Continuar al pago simulado'})).toBeNull();expect(sends).toHaveLength(0);
});
it('un recibo inconsistente conserva la selección y el intento',async()=>{
 const {user,dialog}=await begin();malformed=true;await user.click(within(dialog).getByRole('button',{name:'Simular pago digital'}));expect(await within(dialog).findByRole('alert')).toHaveTextContent('Respuesta de pago incompleta');expect(loadPending()).not.toBeNull();expect(JSON.parse(localStorage.getItem(CART_STORAGE_KEY)!).items).toHaveLength(1);
});
it('un pago vencido libera la selección sin declararla comprada',async()=>{
 const {user,dialog}=await begin();expired=true;await user.click(within(dialog).getByRole('button',{name:'Recuperar estado del pago'}));expect(await within(dialog).findByRole('alert')).toHaveTextContent('venció');expect(loadPending()).toBeNull();expect(JSON.parse(localStorage.getItem(CART_STORAGE_KEY)!).items).toHaveLength(1);expect(within(dialog).queryByRole('heading',{name:'Pedido guardado'})).not.toBeInTheDocument();
});
