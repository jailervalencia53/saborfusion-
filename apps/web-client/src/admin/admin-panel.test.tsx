import {render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {beforeEach,expect,it,vi} from 'vitest';
import AdminPanel from './admin-panel';
const {request}=vi.hoisted(()=>({request:vi.fn()}));
vi.mock('./api',async original=>({...await original<typeof import('./api')>(),adminRequest:request}));
const qrUrl='https://saborfusion.example/#qr='+'a'.repeat(64);
const session={username:'admin',role:'ADMIN' as const,csrf:'c'.repeat(64),expiresAt:new Date(Date.now()+600000).toISOString()};
beforeEach(()=>{request.mockReset();request.mockImplementation(async(path:string)=>{
 if(path==='/summary')return {todayCents:'1290',weekCents:'2580',monthCents:'3870',fiveStars:3,dineIn:2,takeaway:1,bestSellers:[],methods:[],note:'Pagos reales de demostración'};
 if(path.startsWith('/categories'))return {data:[{id:'category',name:'Postres',active:true,description:null}]};
 if(path.startsWith('/products'))return {data:[{id:'p',categoryId:'category',name:'Torta',description:'Chocolate',price:'12.90',preparationMinutes:10,available:true,imageUrl:'/images/platos/lomo-saltado.png'}]};
 if(path.startsWith('/reviews'))return {data:[{id:'r',stars:5,comment:'Muy buena atención'}],total:1};
 if(path==='/tables')return {data:[{id:'t',number:1,capacity:4,status:'AVAILABLE',active:true,qrEnabled:true}]};
 if(path==='/qr/t')return {tableNumber:1,pngBase64:'abc',url:qrUrl};
 if(path==='/images'||path==='/personnel')return {data:[]};return session;
 });});
it('navegación por tarjetas y ventas del servicio propietario, sin apartados retirados',async()=>{render(<AdminPanel initialSession={session}/>);expect(await screen.findByText('Ventas del día')).toBeVisible();expect(screen.getByText('S/ 12.90')).toBeVisible();expect(screen.getByRole('navigation')).toHaveClass('admin-navigation');for(const name of ['Atención','Cuentas','Configuración básica','Imágenes'])expect(screen.queryByRole('button',{name})).toBeNull();expect(request).not.toHaveBeenCalledWith('/tables');});
it('producto compacto, valida decimales y permite selección de archivos',async()=>{const user=userEvent.setup();render(<AdminPanel initialSession={session}/>);await user.click(screen.getByRole('button',{name:'Productos'}));expect(await screen.findByRole('heading',{name:'Torta'},{timeout:5000})).toBeVisible();expect(screen.getByRole('img',{name:'Torta'})).toHaveAttribute('src','/images/platos/lomo-saltado.png');expect(screen.queryByText('Chocolate')).toBeNull();await user.click(screen.getByRole('button',{name:'Editar'}));expect(screen.getByLabelText('Subir imagen del producto')).toHaveAttribute('type','file');await user.clear(screen.getByLabelText('Precio PEN'));await user.type(screen.getByLabelText('Precio PEN'),'12.999');await user.click(screen.getByRole('button',{name:'Guardar producto'}));expect(await screen.findByRole('alert')).toHaveTextContent('dos decimales');expect(request.mock.calls.some(c=>c[1]==='PATCH')).toBe(false);await user.clear(screen.getByLabelText('Precio PEN'));await user.type(screen.getByLabelText('Precio PEN'),'12.95');await user.click(screen.getByRole('button',{name:'Guardar producto'}));await waitFor(()=>expect(request).toHaveBeenCalledWith('/products/p','PATCH',expect.objectContaining({price:'12.95'}),session.csrf));});
it('reseñas muestran estrellas y comentario, sin datos de moderación',async()=>{const user=userEvent.setup();render(<AdminPanel initialSession={session}/>);await user.click(screen.getByRole('button',{name:'Reseñas'}));expect(await screen.findByText('Muy buena atención')).toBeVisible();expect(screen.getByLabelText('5 de 5 estrellas')).toBeVisible();expect(screen.queryByText(/Historial de moderación/)).toBeNull();});
it('QR oficial visible y eliminación confirmada conservando mesa e historial',async()=>{const user=userEvent.setup();render(<AdminPanel initialSession={session}/>);await user.click(screen.getByRole('button',{name:'Mesas y QR'}));expect(await screen.findByAltText('QR oficial de mesa 1')).toBeVisible();const link=screen.getByRole('link',{name:'Abrir carta de mesa 1'});expect(link).toHaveAttribute('href',qrUrl);expect(link).toHaveAttribute('target','_blank');expect(link).toHaveAttribute('rel','noopener noreferrer');await user.click(screen.getByRole('button',{name:'Eliminar QR mesa 1'}));expect(await screen.findByRole('dialog')).toHaveTextContent('La mesa, sus visitas y pedidos se conservarán');expect(request.mock.calls.some(c=>c[1]==='DELETE')).toBe(false);});
it('personal permite crear usuario sin correo y exige contraseñas coincidentes',async()=>{const user=userEvent.setup();render(<AdminPanel initialSession={session}/>);await user.click(screen.getByRole('button',{name:'Personal'}));await user.click(await screen.findByRole('button',{name:'Agregar usuario'}));await user.type(screen.getByLabelText('Nombre de usuario'),'mozo.nuevo');await user.type(screen.getByLabelText('Nueva contraseña'),'Mi frase personal 123');await user.type(screen.getByLabelText('Repite la contraseña'),'Otra frase personal 123');await user.click(screen.getByRole('button',{name:'Guardar'}));expect(await screen.findByRole('alert')).toHaveTextContent('no coinciden');expect(request.mock.calls.some(c=>c[1]==='POST')).toBe(false);});
it('permite pausar productos y reactivarlos conservando los precios',async()=>{
 const user=userEvent.setup();const original=request.getMockImplementation()!;let available=true;
 request.mockImplementation(async(path:string,method?:string,body?:{available:boolean})=>{if(path==='/products/p'&&method==='PATCH'){available=body!.available;return {};}const result=await original(path,method,body);if(path.startsWith('/products?'))result.data[0].available=available;return result;});
 render(<AdminPanel initialSession={session}/>);await user.click(screen.getByRole('button',{name:'Productos'}));await user.click(await screen.findByRole('button',{name:'Desactivar'},{timeout:5000}));
 await waitFor(()=>expect(request).toHaveBeenCalledWith('/products/p','PATCH',{available:false},session.csrf));expect(await screen.findByText('Pausado')).toBeVisible();
 await user.click(screen.getByRole('button',{name:'Activar'}));await waitFor(()=>expect(request).toHaveBeenCalledWith('/products/p','PATCH',{available:true},session.csrf));expect(await screen.findByRole('button',{name:'Desactivar'})).toBeVisible();
});
it('repone las porciones de un plato agotado desde el panel',async()=>{
 const user=userEvent.setup();
 const original=request.getMockImplementation()!;
 let quantity=0,version=3;
 request.mockImplementation(async(path:string,method?:string,body?:{quantity:number;version:number})=>{
  if(path==='/products/p/stock'&&method==='PATCH'){
   expect(body?.version).toBe(version);
   quantity=body!.quantity;
   version++;
   return {};
  }
  const result=await original(path,method,body);
  if(path.startsWith('/products?'))result.data[0].inventory={quantity,reserved:0,availableQuantity:quantity,version};
  return result;
 });
 render(<AdminPanel initialSession={session}/>);
 await user.click(screen.getByRole('button',{name:'Productos'}));
 expect(await screen.findByText('Agotado')).toBeVisible();
 await user.click(screen.getByRole('button',{name:'Existencias'}));
 const field=screen.getByRole('spinbutton',{name:'Porciones preparadas'});
 await user.clear(field);
 await user.type(field,'5');
 await user.click(screen.getByRole('button',{name:'Guardar existencias'}));
 expect(await screen.findByText('5 porciones disponibles')).toBeVisible();
 expect(request).toHaveBeenCalledWith('/products/p/stock','PATCH',{quantity:5,version:3},session.csrf);
});
it('administración apaga el acceso con interruptor y oculta el enlace sin eliminar el QR',async()=>{
 const user=userEvent.setup();
 const original=request.getMockImplementation()!;
 let qrActive=true;
 request.mockImplementation(async(path:string,method?:string,body?:{active:boolean})=>{
  if(path==='/tables/t/qr/status'&&method==='PATCH'){qrActive=body!.active;return {};}
  const result=await original(path,method,body);
  if(path==='/tables')return {data:result.data.map((row:object)=>({...row,qrActive}))};
  return result;
 });
 render(<AdminPanel initialSession={session}/>);
 await user.click(screen.getByRole('button',{name:'Mesas y QR'}));
 const control=await screen.findByRole('switch',{name:'Acceso QR de mesa 1'});
 expect(control).toHaveAttribute('aria-checked','true');
 expect(await screen.findByRole('link',{name:'Abrir carta de mesa 1'})).toBeVisible();
 await user.click(control);
 await waitFor(()=>expect(control).toHaveAttribute('aria-checked','false'));
 expect(screen.queryByRole('link',{name:'Abrir carta de mesa 1'})).toBeNull();
 expect(screen.getByAltText('QR oficial de mesa 1')).toBeVisible();
 expect(request).toHaveBeenCalledWith('/tables/t/qr/status','PATCH',{active:false},session.csrf);
 expect(request.mock.calls.some(call=>call[1]==='DELETE')).toBe(false);
});
it('salir invalida cookie sin guardar claves en localStorage',async()=>{const user=userEvent.setup(),closed=vi.fn(),storage=vi.spyOn(Storage.prototype,'setItem');render(<AdminPanel initialSession={session} onAccessClosed={closed}/>);await user.click(screen.getByRole('button',{name:'Salir'}));await waitFor(()=>expect(closed).toHaveBeenCalled());expect(request).toHaveBeenCalledWith('/auth/session','DELETE',undefined,session.csrf);expect(storage).not.toHaveBeenCalled();});

it('aprueba una valoración de plato del panel para incluirla en el promedio',async()=>{
 const user=userEvent.setup();
 const original=request.getMockImplementation()!;
 let status='PENDING';
 request.mockImplementation(async(path:string,method?:string,body?:{status:string;reason:string})=>{
  if(path==='/reviews/r/moderate'&&method==='POST'){status=body!.status;return {};}
  if(path.startsWith('/reviews?'))return {data:[{id:'r',kind:'PRODUCT',productName:'Lomo saltado',status,stars:5,comment:'Muy bueno'}],total:1};
  return original(path,method,body);
 });
 render(<AdminPanel initialSession={session}/>);
 await user.click(screen.getByRole('button',{name:'Reseñas'}));
 await user.click(await screen.findByRole('button',{name:'Aprobar valoración'}));
 await user.type(screen.getByLabelText('Motivo de aprobación'),'Consumo y valoración verificados.');
 await user.click(screen.getByRole('button',{name:'Confirmar aprobación'}));
 await waitFor(()=>expect(request).toHaveBeenCalledWith('/reviews/r/moderate','POST',{status:'APPROVED',reason:'Consumo y valoración verificados.'},session.csrf));
 expect(await screen.findByText('Aprobada',{exact:true})).toBeVisible();
});
