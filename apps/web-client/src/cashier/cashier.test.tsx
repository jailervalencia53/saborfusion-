import { fireEvent,render,screen,waitFor } from '@testing-library/react';
import { afterEach,describe,expect,it,vi } from 'vitest';
import CashierPanel from './cashier-panel';
import { cashReceived,paymentMethods,tableAmounts,tableState,type CashTable } from './model';
const payment={id:'09502f26-7eb7-4ba0-b4cc-bd1898df12e3',kind:'CHECKOUT' as const,tableId:'table',tableNumber:2,sessionId:'visit',totalCents:'1001',method:'CASH',status:'PENDING',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+600000).toISOString(),items:[{name:'Lomo saltado',quantity:1,notes:'Sin cebolla'}],notes:''};
const table:CashTable={table:{id:'table',number:2,capacity:4,active:true,status:'OCCUPIED',session:{id:'visit',expiresAt:payment.expiresAt}},account:{totalCents:'2000',paidCents:'2000',balanceCents:'0',unverifiedCents:'0',inconsistencies:[]},paidMethods:['YAPE','CASH'],pending:[payment],orders:[]};
const state=vi.hoisted(()=>({live:true}));
vi.mock('./use-cashier',()=>({useCashier:()=>({snapshot:{data:[table],syncedAt:new Date().toISOString()},live:state.live,error:'',sync:vi.fn()})}));
afterEach(()=>{vi.unstubAllGlobals();state.live=true;});
describe('Caja',()=>{
 it('calcula céntimos y vuelto sin decimales binarios, y rechaza formatos ambiguos',()=>{expect(cashReceived('20,00')).toBe(2000n);expect(cashReceived('0.10')).toBe(10n);expect(cashReceived('1.001')).toBeNull();expect(cashReceived('-1')).toBeNull();expect(cashReceived('1e4')).toBeNull();expect(cashReceived('20.00')!-1001n).toBe(999n);});
 it('conserva todos los métodos sin atribuir uno solo a una mesa',()=>{expect(paymentMethods(['YAPE','CASH','YAPE'])).toBe('Yape + Efectivo');expect(paymentMethods(['DEMO_DIGITAL'])).toBe('Digital simulado');expect(paymentMethods([])).toBe('Sin pagos registrados');});
 it('distingue los estados financieros y no suma dos veces pagos parciales',()=>{
  expect(tableAmounts(table)).toEqual({total:3001n,paid:2000n,balance:1001n});expect(tableState(table)).toBe('PARTIAL');
  expect(tableState({...table,table:{...table.table,session:null}})).toBe('FREE');
  expect(tableState({...table,pending:[],account:{...table.account!,totalCents:'0',paidCents:'0'}})).toBe('CONSUMING');
  expect(tableState({...table,pending:[]})).toBe('PAID');
  expect(tableState({...table,account:{...table.account!,totalCents:'0',paidCents:'0'}})).toBe('PENDING');
  expect(tableState({...table,pending:[],orders:[{id:'order',status:'DELIVERED',paid:true,tableNumber:2,totalCents:'2000',createdAt:payment.createdAt,notes:'',items:[]}]})).toBe('RELEASE');
  expect(tableState({...table,account:{...table.account!,unverifiedCents:'10'}})).toBe('REVIEW');
 });
 it('muestra las cuatro pestañas, los productos y métodos mixtos de la mesa',()=>{render(<CashierPanel token={'a'.repeat(64)} onExit={vi.fn()}/>);expect(screen.getByRole('navigation',{name:'Secciones de caja'})).toHaveTextContent('Pago en proceso');expect(screen.getByText('Lomo saltado')).toBeInTheDocument();expect(screen.getByText('Sin cebolla')).toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:/Mesas/}));expect(screen.getByText('Yape + Efectivo')).toBeInTheDocument();expect(screen.getByText('Pago parcial')).toBeInTheDocument();});
 it('exige efectivo suficiente y confirmación; reutiliza la misma clave ante respuesta perdida',async()=>{
  const fetch=vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue(new Response(JSON.stringify({replayed:true})));vi.stubGlobal('fetch',fetch);
  render(<CashierPanel token={'a'.repeat(64)} onExit={vi.fn()}/>);fireEvent.click(screen.getByRole('button',{name:/Mesa 02/}));
  const confirm=screen.getByRole('button',{name:'Confirmar cobro'});expect(confirm).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Dinero recibido (S/)'),{target:{value:'20.00'}});expect(screen.getByText('S/ 9.99')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(confirm);
  await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent('No se pudo confirmar'));
  fireEvent.click(screen.getByRole('button',{name:'Reintentar confirmación'}));
  await waitFor(()=>expect(fetch).toHaveBeenCalledTimes(2));
  expect(fetch.mock.calls[0]![1].headers['Idempotency-Key']).toBe(fetch.mock.calls[1]![1].headers['Idempotency-Key']);
  expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({method:'CASH',receivedCents:2000});
 });
 it('pausa los cobros cuando se pierde la conexión',()=>{state.live=false;render(<CashierPanel token={'a'.repeat(64)} onExit={vi.fn()}/>);expect(screen.getByRole('button',{name:/Mesa 02/})).toBeDisabled();expect(screen.getByText(/operaciones están pausadas/)).toBeInTheDocument();});
});
