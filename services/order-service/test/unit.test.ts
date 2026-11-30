import 'reflect-metadata';
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { canonical, cents, digest, transition } from '../src/policy';
import { ConfigService } from '@nestjs/config';
import { UpstreamService } from '../src/upstream.service';
import {salesPeriods,AdminSalesSummary} from '../src/billing/admin-summary';
it('ventas usa medianoche de Lima y lunes, incluso al cambiar mes y año',()=>{
 const p=salesPeriods(new Date('2026-12-01T03:30:00Z'));
 assert.equal(p.day.toISOString(),'2026-11-30T05:00:00.000Z');assert.equal(p.week.toISOString(),p.day.toISOString());assert.equal(p.month.toISOString(),'2026-11-01T05:00:00.000Z');
 const q=salesPeriods(new Date('2027-01-01T12:00:00Z'));assert.equal(q.week.toISOString(),'2026-12-28T05:00:00.000Z');assert.equal(q.earliest.toISOString(),q.week.toISOString());
});
it('resumen suma céntimos exactos y aportes compartidos una vez, con métodos reales',async()=>{
 const now=new Date(),tx={checkout:{findMany:async(args:any)=>{assert.equal(args.where.sharedCharge,null);return [{totalCents:10n,paidAt:now,method:'DIGITAL_SIMULATED',settledMethod:'CASH'}];}},sharedPart:{findMany:async()=>[{amountCents:20n,paidAt:now,method:'YAPE'}]},order:{groupBy:async()=>[{fulfillment:'DINE_IN',_count:{_all:1}}]},orderItem:{groupBy:async()=>[]},customerReview:{count:async()=>2}};
 const db={$transaction:async(callback:any)=>callback(tx)};
 const result=await new AdminSalesSummary(db as any).get();assert.equal(result.todayCents,'30');assert.equal(result.monthCents,'30');assert.equal(result.methods.length,2);assert.equal(result.dineIn,1);assert.equal(result.takeaway,0);assert.equal(result.fiveStars,2);
});
it('una respuesta de autorización incompleta nunca elimina el filtro del cliente',async context=>{
 context.mock.method(globalThis,'fetch',async()=>new Response('{}',{status:200,headers:{'Content-Type':'application/json'}}));
 const upstream=new UpstreamService(new ConfigService({TABLE_SERVICE_URL:'http://table.test',TABLE_ORDER_SERVICE_KEY:'internal-key'}));
 await assert.rejects(upstream.access('a'.repeat(64),'READ'),{status:503});
 await assert.rejects(upstream.accessById('11111111-1111-4111-8111-111111111111','CREATE'),{status:503});
});
it('convierte precios decimales a céntimos sin aritmética flotante',()=>{assert.equal(cents('0.10')+cents('0.20'),30);assert.equal(cents('38.10')*3,11430);assert.equal(cents('99999999.99'),9999999999);});
it('rechaza precios inválidos, negativos, cero o más de dos decimales',()=>{for(const value of ['0','-1','1.001','NaN','1e3','100000000'])assert.throws(()=>cents(value));});
it('normaliza observaciones y orden sin cambiar la huella de reintento',()=>{const a={fulfillment:'DINE_IN' as const,items:[{productId:'b',quantity:1,notes:' sin sal '},{productId:'a',quantity:2}]};assert.equal(digest(canonical(a)),digest(canonical({...a,items:[...a.items].reverse()})));assert.throws(()=>canonical({...a,items:[a.items[0]!,a.items[0]!]}));});
it('restringe secuencia de estados y permisos',()=>{transition('PENDING','ACCEPTED','manager');transition('ACCEPTED','PREPARING','preparer');transition('PREPARING','READY','preparer');transition('READY','DELIVERED','delivery');assert.throws(()=>transition('PENDING','READY','preparer'));assert.throws(()=>transition('PENDING','ACCEPTED','delivery'));assert.throws(()=>transition('DELIVERED','CANCELLED','manager'));});
