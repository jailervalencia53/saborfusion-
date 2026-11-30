import { useCallback,useEffect,useRef,useState } from 'react';
import { io } from 'socket.io-client';
import { realtimeBaseUrl } from '@/lib/api';
import { billingRequest,BillingError } from '@/billing/api';
import { validCashSnapshot,type CashSnapshot } from './model';
export function useCashier(token:string,expire:()=>void,notify:()=>void){
 const [snapshot,setSnapshot]=useState<CashSnapshot|null>(null),[connected,setConnected]=useState(false),[stale,setStale]=useState(true),[error,setError]=useState('');
 const mounted=useRef(false),busy=useRef(false),dirty=useRef(false),known=useRef<Set<string>|null>(null),position=useRef(0n);
 const handlers=useRef({expire,notify});handlers.current={expire,notify};
 const sync=useCallback(async()=>{
  if(busy.current){dirty.current=true;return;}busy.current=true;
  try{do{
   dirty.current=false;const result=await billingRequest<CashSnapshot>('/api/cashier/snapshot',{token});if(!validCashSnapshot(result))throw Error('Respuesta de caja incompleta.');if(!mounted.current)return;
   const ids=new Set(result.data.flatMap(row=>[...row.pending.map(p=>p.id),...row.orders.filter(o=>o.status==='READY'&&o.paid).map(o=>'ready:'+o.id)]));
   if(known.current&&[...ids].some(id=>!known.current!.has(id)))handlers.current.notify();known.current=ids;
   setSnapshot(result);setStale(false);setError('');
  }while(dirty.current&&mounted.current);
  }catch(cause){if(mounted.current){setStale(true);setError(cause instanceof Error?cause.message:'No se pudo sincronizar caja.');if(cause instanceof BillingError&&cause.status===401)handlers.current.expire();}}
  finally{busy.current=false;}
 },[token]);
 useEffect(()=>{
  mounted.current=true;const socket=io(realtimeBaseUrl || undefined, {path:'/cashier/socket.io',transports:['websocket'],auth:{token}});
  socket.on('connect',()=>{setConnected(true);void sync();});
  socket.on('cashier.changed',(event:{position?:string|null})=>{if(event.position&&/^\d+$/.test(event.position)){const next=BigInt(event.position);if(next<=position.current)return;position.current=next;}void sync();});
  socket.on('disconnect',(reason:string)=>{setConnected(false);if(reason==='io server disconnect')handlers.current.expire();});
  socket.on('connect_error',(cause:Error)=>{setConnected(false);if(/inválido|vencido/.test(cause.message))handlers.current.expire();});
  const online=()=>{socket.connect();void sync();},offline=()=>{setConnected(false);socket.disconnect();};
  const timer=window.setInterval(()=>void sync(),10000);window.addEventListener('online',online);window.addEventListener('offline',offline);window.addEventListener('focus',sync);void sync();
  return()=>{mounted.current=false;socket.removeAllListeners();socket.disconnect();clearInterval(timer);window.removeEventListener('online',online);window.removeEventListener('offline',offline);window.removeEventListener('focus',sync);};
 },[token,sync]);
 return {snapshot,live:connected&&!stale&&snapshot?.brokerConnected!==false,error,sync};
}
