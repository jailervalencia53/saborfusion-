import { useCallback, useEffect, useState } from 'react';
import { baseUrl } from '@/lib/api';
import type { DiningContext } from './api';
import { loadPending } from '@/orders/api';

const STORAGE='saborfusion.customer.v1';
const validToken=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
function randomToken(){return Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,'0')).join('');}
export function useCustomerAccess(qrToken:string|null,context?:DiningContext,onVisitOpened?:()=>void){
  const [token,setToken]=useState('');const [ready,setReady]=useState(false);const [error,setError]=useState('');const [revision,setRevision]=useState(0);
  useEffect(()=>{
    setReady(false);setError('');setToken('');
    if(qrToken===null){
      try{const cached=JSON.parse(sessionStorage.getItem(STORAGE)||'null') as {qrToken?:unknown;token?:unknown}|null;if(cached&&validToken(cached.qrToken)&&validToken(cached.token))setToken(cached.token);}catch{/* Read-only history still requires a valid server credential. */}
      return;
    }
    if(!validToken(qrToken))return;
    try{
      const cached=JSON.parse(sessionStorage.getItem(STORAGE)||'null') as {qrToken?:unknown;token?:unknown}|null;
      if(loadPending()&&(!cached||cached.qrToken!==qrToken||!validToken(cached.token)))throw new Error('Hay un pago pendiente de otra visita. Consulta al mozo antes de cambiar de mesa.');
      const next=cached?.qrToken===qrToken&&validToken(cached.token)?cached.token:randomToken();
      sessionStorage.setItem(STORAGE,JSON.stringify({qrToken,token:next}));setToken(next);
    }catch(cause){setError(cause instanceof Error?cause.message:'No se pudo conservar el acceso temporal en esta pestaña.');}
  },[qrToken,revision]);
  useEffect(()=>{
    setReady(false);
    if(!validToken(qrToken)||!token||!context||context.qrActive===false||(context.session.status!=='OPEN'&&context.qrActive!==true))return;
    const controller=new AbortController();
    void fetch(baseUrl+'/tables/customer-session',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({qrToken,clientToken:token}),signal:controller.signal}).then(async response=>{
      const body=await response.json() as {message?:unknown;grantId?:unknown;tableNumber?:unknown;expiresAt?:unknown;fulfillment?:unknown};
      if(!response.ok)throw new Error(typeof body.message==='string'?body.message:'No pudimos activar tu acceso. Solicita atención al mozo.');
      if(typeof body.grantId!=='string'||!/^[a-f0-9-]{36}$/i.test(body.grantId)||body.tableNumber!==context.table.number||body.fulfillment!=='DINE_IN'||typeof body.expiresAt!=='string'||!Number.isFinite(Date.parse(body.expiresAt))||Date.parse(body.expiresAt)<=Date.now())throw new Error('La autorización del restaurante no es válida');
      if(!controller.signal.aborted){setReady(true);setError('');if(context.session.status!=='OPEN')onVisitOpened?.();}
    }).catch(cause=>{if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:'Sin conexión con el restaurante.');});
    return()=>controller.abort();
  },[qrToken,token,context?.table.number,context?.session.status,context?.session.expiresAt,context?.qrActive,onVisitOpened]);
  const renew=useCallback(()=>{
    if(loadPending()){setError('Recupera o cancela el pago pendiente antes de cambiar el acceso.');return;}
    try{sessionStorage.removeItem(STORAGE);setRevision(value=>value+1);}catch{setError('No se pudo renovar el acceso temporal.');}
  },[]);
  return {token,ready,error,renew};
}
