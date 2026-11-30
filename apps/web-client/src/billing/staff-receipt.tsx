import {useState} from 'react';
import {Printer} from 'lucide-react';
import {openDocumentPdf,BillingError,type DocumentSummary} from './api';
export function StaffReceipt({document,token,expire}:{document:DocumentSummary;token:string;expire:()=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function print(){setBusy(true);setError('');try{await openDocumentPdf('/api/staff/documents/'+document.id+'/print',{token},document.label,'80MM',true);}catch(e){if(e instanceof BillingError&&e.status===401)expire();setError(e instanceof Error?e.message:'No se pudo imprimir.');}finally{setBusy(false);}}
 return <div className="waiter-receipt"><span>{document.kind==='BOLETA'?'Boleta':'Factura'} {document.label}</span><button type="button" className="subtle" disabled={busy||document.status==='VOID'} onClick={()=>void print()}><Printer size={15}/>{busy?'Abriendo…':'Imprimir'}</button>{error&&<p role="alert">{error}</p>}</div>;
}
