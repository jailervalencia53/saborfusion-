import {StaffReceipt} from './staff-receipt';
import { useEffect,useRef,useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog,DialogContent,DialogDescription,DialogTitle } from '@/components/ui/dialog';
import { billingMoney,billingRequest,BillingError,documentKey,type DocumentDetail,type DocumentSummary } from './api';
import { DocumentActions,DocumentView,documentDate } from './documents';
export function StaffDocuments({tableId,visitId,token,expire}:{tableId:string;visitId:string;token:string;expire:()=>void}){
 const [open,setOpen]=useState(false);
 return <><Button type="button" variant="outline" onClick={()=>setOpen(true)}>Precuenta y comprobantes</Button><Dialog open={open} onOpenChange={setOpen}><DialogContent className="billing-dialog"><DialogTitle>Precuenta de la visita</DialogTitle><DialogDescription>Resumen de pagos y selecciones pendientes. La impresión de comprobantes requiere una visita vigente y queda registrada.</DialogDescription>{open&&<VisitDocuments tableId={tableId} visitId={visitId} token={token} expire={expire}/>}</DialogContent></Dialog></>;
}
function VisitDocuments({tableId,visitId,token,expire}:{tableId:string;visitId:string;token:string;expire:()=>void}){
 const path=`/api/staff/tables/${tableId}/visits/${visitId}`;
 const [rows,setRows]=useState<DocumentSummary[]>([]),[detail,setDetail]=useState<DocumentDetail|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);const attempt=useRef<string|null>(null);
 function fail(cause:unknown){if(cause instanceof BillingError&&cause.status===401)expire();setError(cause instanceof Error?cause.message:'No se pudo completar la operación.');}
 async function refresh(){const result=await billingRequest<{data:DocumentSummary[]}>(path+'/documents',{token});setRows(result.data);}
 async function reload(){setBusy(true);setError('');try{await refresh();}catch(cause){fail(cause);}finally{setBusy(false);}}
 useEffect(()=>{let stopped=false;void billingRequest<{data:DocumentSummary[]}>(path+'/documents',{token}).then(value=>{if(!stopped)setRows(value.data);}).catch(cause=>{if(!stopped)fail(cause);});return()=>{stopped=true;};},[path,token]);
 async function view(row:DocumentSummary){setBusy(true);setError('');try{setDetail(await billingRequest<DocumentDetail>('/api/staff/documents/'+row.id,{token}));}catch(cause){fail(cause);}finally{setBusy(false);}}
 async function create(){setBusy(true);setError('');attempt.current??=documentKey();try{const row=await billingRequest<DocumentSummary>(path+'/prebill',{token},'POST',{},attempt.current);await refresh();await view(row);attempt.current=null;}catch(cause){fail(cause);if(cause instanceof BillingError&&cause.status>=400&&cause.status<500)attempt.current=null;}finally{setBusy(false);}}
 return <div className="billing-content"><Button type="button" disabled={busy} onClick={()=>void create()}>{attempt.current?'Reintentar la misma precuenta':'Generar precuenta actualizada'}</Button><Button type="button" variant="ghost" disabled={busy} onClick={()=>void reload()}>Actualizar lista</Button><p className="billing-help">Cada generación nueva guarda una instantánea. No cobra, no envía pedidos y no reemplaza documentos anteriores.</p>{error&&<p role="alert" className="billing-warning">{error}</p>}{busy&&<p role="status">Consultando la visita…</p>}{rows.map(row=><section key={row.id} className="billing-summary"><p>{row.label} · {documentDate(row.issuedAt)} · {billingMoney(row.totalCents)} · {row.status==='VOID'?'Anulado':'Emitido'}</p>{row.kind==='PREBILL'?<><Button type="button" variant="ghost" disabled={busy} onClick={()=>void view(row)}>Ver precuenta</Button><DocumentActions document={row} path="/api/staff/documents" access={{token}} onError={fail}/></>:<StaffReceipt document={row} token={token} expire={expire}/>}</section>)}{!rows.length&&!busy&&<p>Aún no se han generado documentos en esta visita.</p>}{detail&&<DocumentView document={detail}/>}</div>;
}
