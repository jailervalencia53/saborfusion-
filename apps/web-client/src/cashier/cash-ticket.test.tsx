import {render,screen} from '@testing-library/react';
import {expect,it} from 'vitest';
import type {DocumentDetail} from '@/billing/api';
import {CashTicket} from './cash-ticket';
const document:DocumentDetail={id:'receipt',kind:'BOLETA',label:'DEMO-BOLETA-00000007',status:'ISSUED',tableNumber:2,issuedAt:'2026-11-30T12:00:00Z',totalCents:'1001',paidCents:'1001',balanceCents:'0',snapshot:{version:1,isDemo:true,receiver:null,orders:[{id:'12345678-1234-4123-8123-123456789012',status:'DELIVERED',createdAt:'2026-11-30T11:00:00Z'}],lines:[{orderId:null,name:'Lomo saltado',quantity:1,notes:'',source:'ORDER',unitPriceCents:'1001',subtotalCents:'1001'}],payments:[{method:'CASH',amountCents:'1001',paidAt:'2026-11-30T12:00:00Z'}],notes:[],legacyUnverifiedCents:'0'}};
it('presenta el ticket compacto con total, pago y pedido corto sin inventar datos fiscales',()=>{
 render(<CashTicket document={document}/>);
 expect(screen.getByText('Público general')).toBeInTheDocument();expect(screen.getByText('Lomo saltado')).toBeInTheDocument();expect(screen.getByText('#12345678')).toBeInTheDocument();
 expect(screen.getByText('Efectivo')).toBeInTheDocument();expect(screen.queryByText('DNI')).not.toBeInTheDocument();expect(screen.queryByText('RUC')).not.toBeInTheDocument();expect(screen.queryByText(/IGV/)).not.toBeInTheDocument();
 expect(screen.getByText(/SIN VALIDEZ TRIBUTARIA/)).toBeInTheDocument();
});
it('muestra el DNI y nombre únicamente cuando existen en el documento guardado',()=>{
 render(<CashTicket document={{...document,snapshot:{...document.snapshot,receiver:{name:'Cliente de prueba',dni:'12345678',ruc:null,businessName:null,address:null,validation:'FORMAT_ONLY'}}}}/>);
 expect(screen.getByText('Cliente de prueba')).toBeInTheDocument();expect(screen.getByText('DNI')).toBeInTheDocument();expect(screen.getByText('12345678')).toBeInTheDocument();
});
it('conserva métodos mixtos y advierte cuando el documento está anulado',()=>{
 render(<CashTicket document={{...document,status:'VOID',snapshot:{...document.snapshot,payments:[...document.snapshot.payments,{method:'YAPE',amountCents:'1',paidAt:document.issuedAt}]}}}/>);
 expect(screen.getByText('Efectivo + Yape')).toBeInTheDocument();expect(screen.getByText('ANULADO')).toBeInTheDocument();
});
