import 'reflect-metadata';
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { canonical, cents, digest, transition } from '../src/policy';
it('convierte precios decimales a céntimos sin aritmética flotante',()=>{assert.equal(cents('0.10')+cents('0.20'),30);assert.equal(cents('38.10')*3,11430);assert.equal(cents('99999999.99'),9999999999);});
it('rechaza precios inválidos, negativos, cero o más de dos decimales',()=>{for(const value of ['0','-1','1.001','NaN','1e3','100000000'])assert.throws(()=>cents(value));});
it('normaliza observaciones y orden sin cambiar la huella de reintento',()=>{const a={fulfillment:'DINE_IN' as const,items:[{productId:'b',quantity:1,notes:' sin sal '},{productId:'a',quantity:2}]};assert.equal(digest(canonical(a)),digest(canonical({...a,items:[...a.items].reverse()})));assert.throws(()=>canonical({...a,items:[a.items[0]!,a.items[0]!]}));});
it('restringe secuencia de estados y permisos',()=>{transition('PENDING','ACCEPTED','manager');transition('ACCEPTED','PREPARING','preparer');transition('PREPARING','READY','preparer');transition('READY','DELIVERED','delivery');assert.throws(()=>transition('PENDING','READY','preparer'));assert.throws(()=>transition('PENDING','ACCEPTED','delivery'));assert.throws(()=>transition('DELIVERED','CANCELLED','manager'));});
