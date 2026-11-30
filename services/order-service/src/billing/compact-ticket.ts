import PDFDocument from 'pdfkit';
import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import type {DemoDocument} from '../generated/prisma/client';
import {type BillingSnapshot,DEMO_NOTICE,money} from './contracts';
import {documentSummary} from './billing.service';
const logo=readFileSync(resolve(dirname(require.resolve('@saborfusion/order-service/package.json')),'assets/logo-sabor.jpg'));
type Block={text?:string;right?:string;field?:boolean;size?:number;heading?:boolean;center?:boolean;rule?:boolean;image?:boolean;gap?:number};
export async function renderCompactTicket(row:DemoDocument,heading:Buffer,body:Buffer){
 const snapshot=row.snapshot as unknown as BillingSnapshot,label=documentSummary(row).label;
 const width=80*72/25.4,margin=13,content=width-margin*2;
 const date=new Intl.DateTimeFormat('es-PE',{dateStyle:'short',timeStyle:'short',timeZone:'America/Lima'}).format(new Date(snapshot.issuedAt));
 const blocks:Block[]=[{image:true,gap:5},{text:snapshot.restaurant.name,size:12,heading:true,center:true,gap:7},
  {text:row.kind==='FACTURA'?'FACTURA DE DEMOSTRACIÓN':'BOLETA DE VENTA · DEMOSTRACIÓN',size:7,center:true,gap:3},
  {text:label,size:12,heading:true,center:true,gap:8},{rule:true}];
 if(row.status==='VOID')blocks.push({text:'ANULADO',center:true,heading:true,size:12,gap:7});
 blocks.push({text:'Fecha',right:date,field:true},{text:'Mesa',right:String(row.tableNumber).padStart(2,'0'),field:true});
 if(snapshot.orders.length)blocks.push({text:snapshot.orders.length===1?'Pedido':'Pedidos',right:snapshot.orders.map(o=>'#'+o.id.slice(0,8).toUpperCase()).join(', '),field:true});
 const receiver=snapshot.receiver;
 blocks.push({text:'Cliente',right:receiver?.businessName||receiver?.name||'Público general',field:true});
 if(receiver?.dni)blocks.push({text:'DNI',right:receiver.dni,field:true});
 if(receiver?.ruc)blocks.push({text:'RUC',right:receiver.ruc,field:true});
 if(receiver?.address)blocks.push({text:'Dirección',right:receiver.address,field:true});
 blocks.push({rule:true});
 for(const line of snapshot.lines)blocks.push({text:`${line.quantity}  ${line.name}`,right:money(line.subtotalCents),gap:5});
 blocks.push({rule:true},{text:'TOTAL',right:money(snapshot.totalCents),heading:true,size:12,gap:7});
 const methods:Record<string,string>={CASH:'Efectivo',YAPE:'Yape simulado',CARD:'Tarjeta simulada',DEMO_DIGITAL:'Digital simulado'};
 if(snapshot.payments.length)blocks.push({text:'Pago',right:[...new Set(snapshot.payments.map(p=>methods[p.method]??'Método sin identificar'))].join(' + '),field:true,gap:10});
 blocks.push({text:'¡Gracias por tu preferencia!',center:true,size:8,gap:4},{text:DEMO_NOTICE,center:true,size:6.4,gap:0});
 const register=(doc:PDFKit.PDFDocument)=>{doc.registerFont('Heading',heading);doc.registerFont('Body',body);};
 const measure=new PDFDocument({size:[width,780],margin});register(measure);
 const layout=(doc:PDFKit.PDFDocument,block:Block)=>{
  doc.font(block.heading?'Heading':'Body').fontSize(block.size??8);
  const rightWidth=block.field?content-51:68,leftWidth=block.right?content-rightWidth-6:content;
  const options={width:leftWidth,lineGap:1};
  const height=Math.max(doc.heightOfString(block.text??'',options),block.right?doc.heightOfString(block.right,{width:rightWidth,lineGap:1}):0)+(block.gap??3);
  return {rightWidth,leftWidth,height};
 };
 const heights=blocks.map(b=>b.image?49:b.rule?10:layout(measure,b).height);
 const height=Math.min(780,Math.max(220,margin*2+heights.reduce((sum,h)=>sum+h,0)+5));
 measure.resume();measure.end();
 const doc=new PDFDocument({size:[width,height],margin,bufferPages:true,info:{Title:label+' - Demostración',Author:'Saborfusión Restaurant',CreationDate:new Date(snapshot.issuedAt)}});register(doc);
 const chunks:Buffer[]=[];const done=new Promise<Buffer>((resolve,reject)=>{doc.on('data',(chunk:Buffer)=>chunks.push(chunk));doc.once('end',()=>resolve(Buffer.concat(chunks)));doc.once('error',reject);});
 let y=margin;
 for(const block of blocks){
  const space=block.image?49:block.rule?10:layout(doc,block).height;
  if(y+space>height-margin){doc.addPage();y=margin;doc.font('Body').fontSize(7).fillColor('#4A2C1D').text(label+' · Continuación',margin,y,{width:content});y=doc.y+10;}
  if(block.image){doc.image(logo,margin+(content-80)/2,y,{fit:[80,44],align:'center'});y+=space;continue;}
  if(block.rule){doc.moveTo(margin,y+3).lineTo(width-margin,y+3).lineWidth(.55).dash(2,{space:2}).strokeColor('#4A2C1D').stroke().undash();y+=10;continue;}
  const {rightWidth,leftWidth}=layout(doc,block);
  doc.fillColor('#4A2C1D').text(block.text??'',margin,y,{width:leftWidth,lineGap:1,align:block.center?'center':'left'});
  if(block.right)doc.text(block.right,width-margin-rightWidth,y,{width:rightWidth,lineGap:1,align:'right'});
  y+=space;
 }
 doc.end();return done;
}
