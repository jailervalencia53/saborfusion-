import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { readFileSync } from 'node:fs';
import type { DemoDocument } from '../generated/prisma/client';
import { type BillingSnapshot,DEMO_NOTICE,money } from './contracts';
import { documentSummary } from './billing.service';
import { renderCompactTicket } from './compact-ticket';
@Injectable()
export class BillingPdf {
 private readonly heading=readFileSync(require.resolve('@fontsource/playfair-display/files/playfair-display-latin-500-normal.woff'));
 private readonly body=readFileSync(require.resolve('@fontsource/dm-sans/files/dm-sans-latin-400-normal.woff'));
 async render(row:DemoDocument,format:'A4'|'80MM'){
  if(format==='80MM'&&row.kind!=='PREBILL')return renderCompactTicket(row,this.heading,this.body);
  const snapshot=row.snapshot as unknown as BillingSnapshot,label=documentSummary(row).label,ticket=format==='80MM';
  const margin=ticket?14:42,width=ticket?80*72/25.4:595.28,height=ticket?Math.min(1800,Math.max(600,320+snapshot.lines.length*85+snapshot.notes.length*50)):841.89;
  const doc=new PDFDocument({size:[width,height],margin,bufferPages:true,info:{Title:label+' - Demostración',Author:'Saborfusión Restaurant',CreationDate:new Date(snapshot.issuedAt)}});
  const chunks:Buffer[]=[];const completion=new Promise<Buffer>((resolve,reject)=>{doc.on('data',(chunk:Buffer)=>chunks.push(chunk));doc.once('end',()=>resolve(Buffer.concat(chunks)));doc.once('error',reject);});
  doc.registerFont('Heading',this.heading);doc.registerFont('Body',this.body);
  const contentWidth=width-margin*2,fontSize=ticket?9:10.5;let y=margin;
  const date=(value:string)=>new Intl.DateTimeFormat('es-PE',{dateStyle:'short',timeStyle:'short',timeZone:'America/Lima'}).format(new Date(value));
  const clean=(value:string)=>value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'');
  const write=(value:string,size=fontSize,heading=false)=>{
   const text=clean(value);doc.font(heading?'Heading':'Body').fontSize(size);
   const needed=doc.heightOfString(text,{width:contentWidth,lineGap:2})+6;
   if(y+needed>height-margin-25){doc.addPage();header();doc.font(heading?'Heading':'Body').fontSize(size);}
   doc.fillColor('#4A2C1D').text(text,margin,y,{width:contentWidth,lineGap:2});y=doc.y+6;
  };
  const header=()=>{
   y=margin;doc.font('Heading').fontSize(ticket?19:27).fillColor('#4A2C1D').text(snapshot.restaurant.name,margin,y,{width:contentWidth});y=doc.y+7;
   doc.font('Body').fontSize(ticket?7.5:9).text(DEMO_NOTICE,margin,y,{width:contentWidth});y=doc.y+9;
   doc.moveTo(margin,y).lineTo(width-margin,y).strokeColor('#E0A526').lineWidth(1.5).stroke();y+=12;
   if(row.status==='VOID'){doc.fontSize(12).text('ANULADO — DEMOSTRACIÓN',margin,y,{width:contentWidth});y=doc.y+8;}
  };
  header();write(row.kind==='PREBILL'?'Precuenta de la visita':row.kind==='BOLETA'?'Boleta de demostración':'Factura de demostración',ticket?15:20,true);
  write(label);write('Emisión: '+date(snapshot.issuedAt)+' · America/Lima');write('Mesa '+String(row.tableNumber).padStart(2,'0'));
  if(snapshot.receiver){const receiver=snapshot.receiver;if(receiver.name)write('Cliente: '+receiver.name);if(receiver.dni)write('DNI: '+receiver.dni);if(receiver.ruc)write('RUC del cliente: '+receiver.ruc);if(receiver.businessName)write('Razón social: '+receiver.businessName);if(receiver.address)write('Dirección fiscal: '+receiver.address);write('Identificación validada solo por formato; sin consulta a SUNAT.',ticket?7.5:9);}
  if(row.kind==='PREBILL')write('NO ES UN COMPROBANTE TRIBUTARIO. Importes al momento de emisión; selecciones y saldos pueden cambiar. No crea un cargo nuevo ni cambia el pago anticipado.',ticket?8:9);
  for(const order of snapshot.orders)write('Pedido '+order.id+(row.kind==='PREBILL'?' · registrado '+date(order.createdAt):''),ticket?7.5:9);
  write('Detalle de productos',ticket?13:16,true);
  for(const item of snapshot.lines){
   write(`${item.quantity} × ${item.name}`);
   write(`${money(item.unitPriceCents)} c/u · Subtotal ${money(item.subtotalCents)}`,ticket?8:9);
   if(item.source==='PENDING_SELECTION')write('SELECCIÓN PENDIENTE DE PAGO — aún no enviada a cocina',ticket?7.5:9);
   if(item.notes)write('Observaciones: '+item.notes,ticket?8:9);
  }
  if(!snapshot.lines.length)write('No hay consumos registrados en esta instantánea.');
  write('Subtotal: '+money(snapshot.totalCents));write('Total registrado: '+money(snapshot.totalCents),ticket?12:15,true);
  write('Pagos confirmados de demostración: '+money(snapshot.paidCents));
  if(row.kind==='PREBILL')write('Saldo pendiente / por confirmar: '+money(snapshot.balanceCents),ticket?11:13,true);
  for(const payment of snapshot.payments)write(`${payment.method==='CASH'?'Efectivo registrado por el mozo':payment.method==='YAPE'?'Yape simulado':payment.method==='CARD'?'Tarjeta simulada':'Digital simulado'} · ${money(payment.amountCents)} · ${date(payment.paidAt)} · Pago ${payment.checkoutId.slice(0,8)}`,ticket?8:9);
  for(const note of snapshot.notes)write(note,ticket?7.5:9);
  write('No enviado a SUNAT. No acredita identidad, estado de RUC ni tratamiento tributario.',ticket?7.5:9);
  const pages=doc.bufferedPageRange();
  for(let page=pages.start;page<pages.start+pages.count;page++){doc.switchToPage(page);const bottom=doc.page.margins.bottom;doc.page.margins.bottom=0;doc.font('Body').fontSize(7).fillColor('#4A2C1D').text(`${label} · ${page+1}/${pages.count} · SIN VALIDEZ TRIBUTARIA`,margin,height-18,{width:contentWidth,height:10,lineBreak:false});doc.page.margins.bottom=bottom;}
  doc.end();return completion;
 }
}
