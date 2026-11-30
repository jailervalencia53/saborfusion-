import { useEffect,useRef,useState } from 'react';
import { io } from 'socket.io-client';
import { realtimeBaseUrl } from '@/lib/api';
import { getMyOrders,TrackingError } from './api';
import { acceptNotice,mergeSnapshot,statusLabels,type TrackedOrder } from './model';

function sound(context:AudioContext){const cue=context.createOscillator(),gain=context.createGain();cue.frequency.value=660;gain.gain.setValueAtTime(.08,context.currentTime);gain.gain.exponentialRampToValueAtTime(.001,context.currentTime+.2);cue.connect(gain).connect(context.destination);cue.start();cue.stop(context.currentTime+.2);}
export function useMyOrders(token:string,open:boolean){
  const [orders,setOrders]=useState<TrackedOrder[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(false),[connection,setConnection]=useState<'connecting'|'live'|'offline'|'fallback'|'expired'>('connecting');
  const [announcement,setAnnouncement]=useState(''),[soundEnabled,setSoundEnabled]=useState(false),[soundError,setSoundError]=useState('');
  const [scope,setScope]=useState(token);
  const refreshRef=useRef<()=>void>(()=>{}),audio=useRef<AudioContext|null>(null);
  useEffect(()=>{
    setOrders([]);setScope(token);setError('');setAnnouncement('');setConnection('connecting');
    if(!open||!token){setLoading(false);return;}
    let stopped=false,running=false,dirty=false,hasSnapshot=false,expired=false;let current:TrackedOrder[]=[];let controller:AbortController|undefined;let expiryTimer:number|undefined;
    const seen=new Set<string>();const socket=io(realtimeBaseUrl + '/customer',{path:'/staff/socket.io',transports:['websocket'],auth:{token},autoConnect:false});
    const expire=()=>{expired=true;window.clearTimeout(expiryTimer);current=[];setOrders([]);setConnection('expired');setError('Tu acceso venció o fue revocado. Solicita ayuda al personal para revisar tus pedidos.');socket.disconnect();};
    const sync=async()=>{
      if(stopped||expired)return;if(running){dirty=true;return;}running=true;
      do{
        dirty=false;controller=new AbortController();const timeout=window.setTimeout(()=>controller?.abort(),12000);setLoading(true);
        try{
          const incoming=await getMyOrders(token,controller.signal);if(stopped||expired)break;
          window.clearTimeout(expiryTimer);const remaining=Date.parse(incoming.expiresAt)-Date.now();if(remaining<=0){expire();break;}expiryTimer=window.setTimeout(expire,remaining);
          const merged=incoming.orders.map(row=>mergeSnapshot(current.find(old=>old.id===row.id),row));
          const changed=merged.find(row=>{const old=current.find(old=>old.id===row.id);return hasSnapshot&&(!old||row.version>old.version||row.kitchen.received&&!old.kitchen.received);});
          if(changed){const old=current.find(old=>old.id===changed.id);setAnnouncement(`Pedido ${changed.id.slice(0,8)}: ${changed.kitchen.received&&!old?.kitchen.received&&changed.status==='PENDING'?'Recibido en cocina':statusLabels[changed.status]}.`);if(audio.current?.state==='running')sound(audio.current);}
          current=merged;hasSnapshot=true;setOrders(merged);setError('');
          if(socket.connected)for(const order of merged.slice(0,100))socket.emit('customer.subscribe',order.id);
        }catch(cause){if(stopped)break;if(cause instanceof TrackingError&&[401,403].includes(cause.status))expire();else setError(cause instanceof Error?cause.message:'No se pudo sincronizar el seguimiento.');}
        finally{window.clearTimeout(timeout);if(!stopped)setLoading(false);}
      }while(dirty&&!stopped&&!expired);
      running=false;
    };
    refreshRef.current=()=>void sync();
    socket.on('connect',()=>{setConnection('fallback');void sync();});
    socket.on('customer.stream-status',({ready}:{ready:boolean})=>setConnection(ready?'live':'fallback'));
    socket.on('disconnect',()=>{if(!expired)setConnection('offline');});
    socket.on('connect_error',(cause:Error&{data?:{code?:string}})=>{if(cause.data?.code==='UNAUTHORIZED')expire();else setConnection('offline');});
    socket.on('customer.expired',expire);
    socket.on('customer.sync-required',()=>void sync());
    socket.on('customer.order.changed',(event:unknown)=>{if(acceptNotice(event,seen,current))void sync();});
    const focus=()=>void sync();const visible=()=>{if(document.visibilityState==='visible')void sync();};
    window.addEventListener('online',focus);window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);
    const timer=window.setInterval(()=>void sync(),12000);socket.connect();void sync();
    return()=>{stopped=true;controller?.abort();window.clearTimeout(expiryTimer);window.clearInterval(timer);window.removeEventListener('online',focus);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);socket.removeAllListeners();socket.disconnect();refreshRef.current=()=>{};};
  },[token,open]);
  useEffect(()=>{if(!open){setSoundEnabled(false);const previous=audio.current;audio.current=null;void previous?.close().catch(()=>{});}},[open]);
  useEffect(()=>()=>{void audio.current?.close().catch(()=>{});},[]);
  async function toggleSound(){
    setSoundError('');try{const context=audio.current??new AudioContext();audio.current=context;if(soundEnabled)await context.suspend();else{await context.resume();if(context.state!=='running')throw Error();}setSoundEnabled(!soundEnabled);}catch{setSoundError('No se pudo activar el sonido. El seguimiento visual sigue disponible.');}
  }
  return {orders:scope===token?orders:[],error,loading,connection,announcement,soundEnabled,soundError,toggleSound,refresh:()=>refreshRef.current()};
}
