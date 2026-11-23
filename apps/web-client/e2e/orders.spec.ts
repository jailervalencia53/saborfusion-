import { test,expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
test.use({trace:'off',screenshot:'off',video:'off'});
test('pedido real desde carrito, respuesta perdida, reintento y PostgreSQL/outbox confirmados',async({page})=>{
 test.setTimeout(60000);
 const helper=resolve('../../infrastructure/order-e2e.cjs');execFileSync(process.execPath,[helper,'prepare'],{stdio:'pipe'});
 const grant=JSON.parse(readFileSync(resolve('../../.cache/order-e2e.json'),'utf8')) as {token:string};
 await page.goto('/');await page.getByRole('searchbox').fill('lomo');await page.getByRole('button',{name:'Agregar Lomo saltado al carrito'}).click();await page.getByRole('button',{name:'Abrir carrito, 1 producto'}).click();
 const drawer=page.getByRole('dialog');await drawer.getByLabel('Observaciones para Lomo saltado').fill('Sin cebolla - prueba E2E');
 await drawer.getByLabel('Código de cliente entregado por el personal').fill(grant.token);
 await expect(drawer.getByRole('button',{name:'Revisar pedido con el servidor'})).toBeEnabled();await drawer.getByRole('button',{name:'Revisar pedido con el servidor'}).click();
 await expect(drawer.getByText('Total confirmado: S/ 38.00')).toBeVisible();
 let firstId='';let key='';
 await page.route('**/api/orders',async route=>{key=route.request().headers()['idempotency-key']!;const response=await route.fetch();expect(response.status()).toBe(201);const result=await response.json() as {order:{id:string}};firstId=result.order.id;await route.abort('failed');});
 await drawer.getByRole('button',{name:'Confirmar pedido',exact:true}).click();await expect(drawer.getByRole('alert')).toContainText('Sin respuesta');
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('saborfusion.cart.v1')!).items.length)).toBe(1);
 await expect(drawer.getByRole('button',{name:'Eliminar Lomo saltado'})).toBeDisabled();await page.unroute('**/api/orders');
 // Recargar obliga a recuperar el intento persistido y reintroducir el código (nunca persistido).
 await page.reload();await page.getByRole('button',{name:'Abrir carrito, 1 producto'}).click();await drawer.getByLabel('Código de cliente entregado por el personal').fill(grant.token);
 const responsePromise=page.waitForResponse(response=>response.url().endsWith('/api/orders')&&response.request().method()==='POST');await drawer.getByRole('button',{name:'Reintentar mismo pedido'}).click();const response=await responsePromise;
 expect(response.request().headers()['idempotency-key']).toBe(key);const receipt=await response.json() as {order:{id:string;status:string;totalCents:number};replayed:boolean};expect(receipt.order.id).toBe(firstId);expect(receipt.replayed).toBe(true);expect(receipt.order.status).toBe('PENDING');
 await expect(drawer.getByRole('heading',{name:'Pedido guardado'})).toBeVisible();await expect(drawer.getByText(firstId,{exact:true})).toBeVisible();expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('saborfusion.cart.v1')!).items.length)).toBe(0);
 const saved=JSON.parse(execFileSync(process.execPath,[helper,'verify',firstId],{encoding:'utf8'})) as {eventPublished:boolean;totalCents:number;status:string};expect(saved.eventPublished).toBe(true);expect(saved.totalCents).toBe(3800);expect(saved.status).toBe('PENDING');
 const own=await page.request.get('/api/orders/'+firstId,{headers:{Authorization:'Bearer '+grant.token}});expect(own.status()).toBe(200);const outsider=await page.request.get('/api/orders/'+firstId,{headers:{Authorization:'Bearer '+'f'.repeat(64)}});expect(outsider.status()).toBe(401);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
