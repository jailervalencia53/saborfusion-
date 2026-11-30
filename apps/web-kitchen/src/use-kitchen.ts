import { useCallback,useEffect,useRef,useState } from 'react';
import { io } from 'socket.io-client';
import { KitchenError,kitchenRequest,validSnapshot,type Snapshot,type Ticket } from './api';
const empty:Snapshot={data:[],sourceAvailable:false,brokerConnected:false,lastSync:null};
export function useKitchen(token:string,onExpired:()=>void,onNew:(count:number)=>void){
 const [snapshot,setSnapshot]=useState<Snapshot>(empty);const [connected,setConnected]=useState(false);const [loading,setLoading]=useState(true);const [error,setError]=useState('');const [busy,setBusy]=useState<string[]>([]);
 const mounted=useRef(false);const syncing=useRef(false);const dirty=useRef(false);const known=useRef<Set<string>|null>(null);
 const expiredRef=useRef(onExpired);expiredRef.current=onExpired;const newRef=useRef(onNew);newRef.current=onNew;
 const sync=useCallback(async()=>{
  if(syncing.current){dirty.current=true;return;}syncing.current=true;
  try{
   do{dirty.current=false;const result=await kitchenRequest<Snapshot>('/tickets',token);if(!validSnapshot(result))throw new Error('Respuesta de cocina no válida');if(!mounted.current)return;
    const added=known.current?result.data.filter(ticket=>!known.current!.has(ticket.id)).length:0;known.current=new Set(result.data.map(ticket=>ticket.id));setSnapshot(result);setError('');if(added)newRef.current(added);
   }while(dirty.current&&mounted.current);
  }catch(cause){if(mounted.current){setSnapshot(current=>({...current,sourceAvailable:false}));setError(cause instanceof Error?cause.message:'No se pudo sincronizar');if(cause instanceof KitchenError&&cause.status===401)expiredRef.current();}}
  finally{syncing.current=false;if(mounted.current)setLoading(false);}
 },[token]);
 useEffect(()=>{
  mounted.current=true;
  const socket=io(import.meta.env.VITE_REALTIME_BASE_URL || undefined, {path:'/kitchen/socket.io',transports:['websocket'],auth:{token},reconnectionDelay:1000,reconnectionDelayMax:5000});
  socket.on('connect',()=>{if(!mounted.current)return;setConnected(true);void sync();});
  socket.on('kitchen.changed',()=>void sync());
  socket.on('disconnect',(reason:string)=>{if(!mounted.current)return;setConnected(false);if(reason==='io server disconnect')expiredRef.current();});
  socket.on('connect_error',(cause:Error)=>{if(!mounted.current)return;setConnected(false);if(/inválido|vencido|autorizado/.test(cause.message))expiredRef.current();});
  void sync();const timer=setInterval(()=>void sync(),15000);const focus=()=>{if(document.visibilityState==='visible')void sync();};window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);
  const offline=()=>{setConnected(false);socket.disconnect();};const online=()=>{socket.connect();void sync();};window.addEventListener('offline',offline);window.addEventListener('online',online);
  return()=>{mounted.current=false;socket.removeAllListeners();socket.disconnect();clearInterval(timer);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus);window.removeEventListener('offline',offline);window.removeEventListener('online',online);};
 },[token,sync]);
 async function change(ticket:Ticket,action:'start'|'ready'){
  if(busy.includes(ticket.id)||!connected||!snapshot.sourceAvailable)return;setBusy(current=>[...current,ticket.id]);setError('');
  try{await kitchenRequest('/tickets/'+ticket.id+'/'+action,token,'POST',{expectedVersion:ticket.orderVersion});await sync();}
  catch(cause){const message=cause instanceof Error?cause.message:'Cambio sin confirmar';if(cause instanceof KitchenError&&cause.status===401)expiredRef.current();await sync();if(mounted.current)setError(message);}
  finally{if(mounted.current)setBusy(current=>current.filter(id=>id!==ticket.id));}
 }
 return {snapshot,connected,loading,error,busy,sync,change};
}
