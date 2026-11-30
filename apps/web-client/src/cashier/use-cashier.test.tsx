import {act,renderHook,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {useCashier} from './use-cashier';
const mock=vi.hoisted(()=>({handlers:new Map<string,(event?:never)=>void>(),connect:vi.fn(),disconnect:vi.fn()}));
vi.mock('socket.io-client',()=>({io:()=>({on:(name:string,fn:()=>void)=>{mock.handlers.set(name,fn);},connect:mock.connect,disconnect:mock.disconnect,removeAllListeners:()=>mock.handlers.clear()})}));
const snapshot=()=>new Response(JSON.stringify({data:[],syncedAt:new Date().toISOString()}),{status:200});
let fetchMock:ReturnType<typeof vi.fn>;
beforeEach(()=>{fetchMock=vi.fn().mockImplementation(async()=>snapshot());vi.stubGlobal('fetch',fetchMock);mock.handlers.clear();});
afterEach(()=>vi.unstubAllGlobals());
function emit(name:string,event?:unknown){act(()=>mock.handlers.get(name)?.(event as never));}
it('sincroniza completamente al entrar y al recuperar la conexión',async()=>{
 const {result}=renderHook(()=>useCashier('a'.repeat(64),vi.fn(),vi.fn()));
 await waitFor(()=>expect(result.current.snapshot?.data).toEqual([]));expect(result.current.live).toBe(false);
 emit('connect');await waitFor(()=>expect(result.current.live).toBe(true));
 const initial=fetchMock.mock.calls.length;
 act(()=>window.dispatchEvent(new Event('offline')));expect(result.current.live).toBe(false);
 act(()=>window.dispatchEvent(new Event('online')));emit('connect');
 await waitFor(()=>expect(result.current.live).toBe(true));expect(fetchMock.mock.calls.length).toBeGreaterThan(initial);
 expect(fetchMock.mock.calls.every(([path])=>path==='/api/cashier/snapshot')).toBe(true);
});
it('ignora eventos repetidos o fuera de orden y consulta la fuente propietaria',async()=>{
 const {result}=renderHook(()=>useCashier('a'.repeat(64),vi.fn(),vi.fn()));await waitFor(()=>expect(result.current.snapshot).not.toBeNull());
 emit('cashier.changed',{position:'3'});await waitFor(()=>expect(fetchMock).toHaveBeenCalledTimes(2));
 emit('cashier.changed',{position:'3'});emit('cashier.changed',{position:'2'});expect(fetchMock).toHaveBeenCalledTimes(2);
 emit('cashier.changed',{position:'4'});await waitFor(()=>expect(fetchMock).toHaveBeenCalledTimes(3));
});
it('un error conserva la última lectura, pausa operaciones y exige nueva sincronización',async()=>{
 const expire=vi.fn();const {result}=renderHook(()=>useCashier('a'.repeat(64),expire,vi.fn()));await waitFor(()=>expect(result.current.snapshot).not.toBeNull());
 emit('connect');await waitFor(()=>expect(result.current.live).toBe(true));
 fetchMock.mockRejectedValueOnce(new TypeError('offline'));emit('cashier.changed',{position:'1'});
 await waitFor(()=>expect(result.current.live).toBe(false));expect(result.current.snapshot).not.toBeNull();
 emit('connect');await waitFor(()=>expect(result.current.live).toBe(true));
 fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({message:'Acceso vencido'}),{status:401}));emit('cashier.changed',{position:'2'});
 await waitFor(()=>expect(expire).toHaveBeenCalledTimes(1));
});
