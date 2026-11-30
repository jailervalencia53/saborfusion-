import {useState} from 'react';
import {Download,Printer} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {CashTicket} from '@/cashier/cash-ticket';
import {openDocumentPdf,type DocumentDetail} from './api';

export function CustomerTicket({document,token,onError}:{document:DocumentDetail;token:string;onError:(error:unknown)=>void}){
 const [busy,setBusy]=useState(false);
 async function pdf(print:boolean){setBusy(true);try{await openDocumentPdf('/api/documents/'+document.id+'/pdf',{token},document.label,'80MM',print);}catch(e){onError(e);}finally{setBusy(false);}}
 return <div className="customer-ticket-wrap"><h3 className="sr-only">{document.kind==='FACTURA'?'Factura de demostración':'Boleta de demostración'}</h3><CashTicket document={document}/><div className="ticket-actions"><Button disabled={busy} onClick={()=>void pdf(true)}><Printer size={16}/>Imprimir</Button><Button variant="outline" disabled={busy} onClick={()=>void pdf(false)}><Download size={16}/>Guardar PDF</Button></div></div>;
}
