export type DocumentKind='BOLETA'|'FACTURA'|'PREBILL';
export interface DocumentSummary {id:string;kind:DocumentKind;label:string;status:'ISSUED'|'VOID';tableNumber:number;issuedAt:string;totalCents:string;paidCents:string;balanceCents:string;orderIds?:string[];}
export interface DocumentDetail extends DocumentSummary {snapshot:{version:1;isDemo:true;receiver:{name:string|null;dni:string|null;ruc:string|null;businessName:string|null;address:string|null;validation:'FORMAT_ONLY'}|null;orders:{id:string;status:string;createdAt:string}[];lines:{orderId:string|null;name:string;quantity:number;notes:string;source:'ORDER'|'PENDING_SELECTION';unitPriceCents:string;subtotalCents:string}[];payments:{checkoutId?:string;method:string;amountCents:string;paidAt:string}[];notes:string[];legacyUnverifiedCents:string};audit?:{action:string;actorRole:string;actorId:string;reason:string|null;createdAt:string}[];}
export interface DocumentOptions {dniRequired:boolean;dniThresholdCents:string;facturaAddressRequired:boolean;}
export interface BillingAccess {token?:string;csrf?:string;}
export class BillingError extends Error {constructor(message:string,readonly status:number){super(message);}}
export function billingMoney(value:string){if(!/^\d{1,19}$/.test(value))throw Error('Importe de documento inválido');const amount=BigInt(value);return `S/ ${(amount/100n).toLocaleString('es-PE')}.${(amount%100n).toString().padStart(2,'0')}`;}
export function documentKey(){const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]!&15)|64;bytes[8]=(bytes[8]!&63)|128;const text=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');return `${text.slice(0,8)}-${text.slice(8,12)}-${text.slice(12,16)}-${text.slice(16,20)}-${text.slice(20)}`;}
export async function billingRequest<T>(path:string,access:BillingAccess={},method='GET',body?:unknown,key?:string):Promise<T>{
 let response:Response;try{response=await fetch(path,{method,cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json',...(access.token?{Authorization:'Bearer '+access.token}:{}),...(path.startsWith('/api/admin/')?{'X-Admin-Request':'1'}:{}),...(access.csrf?{'X-CSRF-Token':access.csrf}:{}),...(key?{'Idempotency-Key':key}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(25000)});}catch{throw new BillingError('No se pudo confirmar la respuesta. Consulta el historial o reintenta la misma emisión; el sistema evita duplicarla.',0);}
 const payload=await response.json() as {message?:unknown};if(!response.ok)throw new BillingError(typeof payload.message==='string'?payload.message:Array.isArray(payload.message)?payload.message.join('. '):'No se pudo completar la operación.',response.status);return payload as T;
}
export async function openDocumentPdf(path:string,access:BillingAccess,label:string,format:'A4'|'80MM',print=false){
 const popup=print?window.open('about:blank','_blank'):null;if(popup)popup.opener=null;
 try{
  const response=await fetch(path+'?format='+format,{headers:access.token?{Authorization:'Bearer '+access.token}:{},credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(25000)});
  if(!response.ok){const error=await response.json().catch(()=>null) as {message?:string}|null;throw new BillingError(error?.message||'No se pudo obtener el PDF.',response.status);}
  if(!response.headers.get('content-type')?.startsWith('application/pdf'))throw new BillingError('El servidor no devolvió un PDF válido.',502);
  const url=URL.createObjectURL(await response.blob());window.setTimeout(()=>URL.revokeObjectURL(url),180000);
  if(print){if(!popup)throw new BillingError('El navegador bloqueó la ventana de impresión. Permite abrir ventanas o descarga el PDF para imprimirlo.',0);popup.location.href=url;}
  else{const link=document.createElement('a');link.href=url;link.download=label+'-'+format+'.pdf';document.body.append(link);link.click();link.remove();}
 }catch(error){popup?.close();throw error;}
}
