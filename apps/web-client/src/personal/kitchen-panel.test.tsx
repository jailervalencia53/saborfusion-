import {render,screen,waitFor,fireEvent} from '@testing-library/react';
import {afterEach,beforeEach,it,expect,vi} from 'vitest';
import KitchenPanel from './kitchen-panel';
vi.mock('socket.io-client',()=>({io:()=>({on:vi.fn(),connect:vi.fn(),disconnect:vi.fn(),removeAllListeners:vi.fn()})}));
const id='11111111-1111-4111-8111-111111111111';
const product={id,categoryId:id,name:'Lomo saltado',description:'Plato peruano',price:'38.00',currency:'PEN',imageUrl:'/images/platos/lomo-saltado.webp',available:true,preparationMinutes:15};
const ticket={id,tableNumber:3,fulfillment:'DINE_IN',status:'PENDING',orderStatus:'PENDING',orderVersion:0,active:true,notes:'Poco picante para todos',items:[{productId:id,name:'Lomo saltado',quantity:2,notes:'Sin cebolla'}],orderedAt:new Date().toISOString()};
let fetcher:ReturnType<typeof vi.fn>;
beforeEach(()=>{fetcher=vi.fn(async(url)=>Response.json(String(url).startsWith('/api/products/')?product:{data:[ticket],sourceAvailable:true,brokerConnected:true,lastSync:new Date().toISOString()}));vi.stubGlobal('fetch',fetcher);});
afterEach(()=>vi.unstubAllGlobals());
it('muestra foto de la carta, cantidades y ambas observaciones sin habilitar acciones desconectadas',async()=>{
 render(<KitchenPanel token={'a'.repeat(64)} onExit={()=>{}}/>);
 expect(await screen.findByText('Sin cebolla')).toBeVisible();expect(screen.getByText('Poco picante para todos')).toBeVisible();expect(screen.getByText('2 ×')).toBeVisible();
 await waitFor(()=>expect(screen.getByRole('img',{name:'Lomo saltado'})).toHaveAttribute('src',product.imageUrl));
 expect(screen.getByRole('button',{name:'Iniciar preparación'})).toBeDisabled();
 expect(fetcher.mock.calls.find(([url])=>String(url).startsWith('/api/kitchen/tickets'))?.[1].headers.Authorization).toBe('Bearer '+'a'.repeat(64));
});
it('un error de imagen usa placeholder y conserva las indicaciones',async()=>{
 render(<KitchenPanel token={'a'.repeat(64)} onExit={()=>{}}/>);
 const photo=await screen.findByRole('img',{name:'Lomo saltado'});fireEvent.error(photo);
 expect(photo).toHaveAttribute('src','/images/menu-placeholder.svg');expect(screen.getByText('Sin cebolla')).toBeVisible();
});
