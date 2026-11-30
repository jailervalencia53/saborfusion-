import {render,screen,waitFor,fireEvent} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {CartProvider} from '@/cart/cart-context';
import GastronomicAssistant from './gastronomic-assistant';
const product={id:'11111111-1111-4111-8111-111111111111',categoryId:'22222222-2222-4222-8222-222222222222',name:'Lomo saltado',description:'Descripción real',price:'38.00',currency:'PEN',imageUrl:'/images/platos/lomo-saltado.webp',available:true,preparationMinutes:25};
const answer={message:'Una opción de nuestra carta.',source:'ollama',reason:'verified',products:[{...product,quantity:1,priceCents:3800,rating:null}],totalCents:3800,budgetCents:5000,selection:'combination'};
let fetcher:ReturnType<typeof vi.fn>;
beforeEach(()=>{localStorage.clear();sessionStorage.clear();fetcher=vi.fn(async(url)=>Response.json(String(url).includes('/assistant/chat')?answer:product));vi.stubGlobal('fetch',fetcher);});
afterEach(()=>vi.unstubAllGlobals());
const show=(open=true,view=vi.fn())=>render(<CartProvider><GastronomicAssistant open={open} onOpenChange={()=>{}} onView={view}/></CartProvider>);
it('no consulta IA ni abre chat automáticamente; bienvenida no realiza escrituras',()=>{show(false);expect(screen.queryByRole('dialog')).toBeNull();expect(fetcher).not.toHaveBeenCalled();});
it('consulta sin enviar credenciales y agrega solo tras acción explícita revalidando precio y disponibilidad',async()=>{
 const user=userEvent.setup();show();await user.type(screen.getByLabelText('Tu pregunta gastronómica'),'Tengo S/ 50');await user.click(screen.getByRole('button',{name:'Enviar pregunta'}));await screen.findByRole('heading',{name:product.name});expect(localStorage.getItem('saborfusion.cart.v1')??'').not.toContain(product.id);
 const call=fetcher.mock.calls.find(([url])=>String(url).includes('/assistant/chat'))!;expect(call[1].headers).toEqual({'Content-Type':'application/json'});expect(JSON.parse(call[1].body)).toEqual({message:'Tengo S/ 50',history:[]});
 await user.click(screen.getByRole('button',{name:'Agregar Lomo saltado al carrito'}));await waitFor(()=>expect(fetcher.mock.calls.some(([url])=>String(url).includes('/products/'+product.id))).toBe(true));expect(await screen.findByText(/añadido al carrito/)).toBeVisible();
});
it('abre detalle y distingue recomendaciones básicas cuando Ollama no está disponible',async()=>{
 fetcher.mockImplementation(async()=>Response.json({...answer,source:'catalog',reason:'timeout'}));const view=vi.fn();show(true,view);await userEvent.click(screen.getByRole('button',{name:'Postres'}));await screen.findByText('Sugerencia de la carta · Modo básico');await userEvent.click(screen.getByRole('button',{name:'Ver Lomo saltado'}));expect(view).toHaveBeenCalledWith(product.id);
});
it('no agrega un plato agotado durante la revalidación y muestra error accesible',async()=>{
 show();await userEvent.click(screen.getByRole('button',{name:'Económico'}));await screen.findByRole('heading',{name:product.name});fetcher.mockImplementation(async()=>Response.json({...product,available:false}));await userEvent.click(screen.getByRole('button',{name:'Agregar Lomo saltado al carrito'}));expect(await screen.findByText(/ya no está disponible/)).toBeVisible();
});
it('los errores de consulta permiten continuar usando el chat y no simulan IA',async()=>{
 fetcher.mockResolvedValue(Response.json({message:'limit'}, {status:429}));show();fireEvent.change(screen.getByLabelText('Tu pregunta gastronómica'),{target:{value:'Algo rico'}});fireEvent.click(screen.getByRole('button',{name:'Enviar pregunta'}));expect(await screen.findByRole('alert')).toHaveTextContent(/varias consultas/);expect(screen.queryByRole('heading',{name:product.name})).toBeNull();
});
