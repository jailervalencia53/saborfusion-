import { test,expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { config } from 'dotenv';
config({path:resolve('../../.env'),quiet:true});
test('pedido real desde carrito llega al pase, reconecta y termina listo en ambas bases',async({page,context},testInfo)=>{
 const verify=resolve('../../infrastructure/verify-kitchen.cjs');const existing=JSON.parse(execFileSync(process.execPath,[verify,'existing'],{encoding:'utf8'})) as {id:string}[];expect(existing.length).toBeGreaterThan(0);expect(new Set(existing.map(order=>order.id)).size).toBe(existing.length);
 await page.goto('/');await expect(page.getByRole('heading',{name:'Acceso a cocina'})).toBeVisible();
 await page.getByLabel('Clave de acceso del personal').fill(process.env.KITCHEN_STAFF_ACCESS_KEY!);await page.getByRole('button',{name:'Entrar al pase'}).click();await expect(page.getByText('En vivo',{exact:true})).toBeVisible();
 // Stored historical tickets remain unique, but the integrated kitchen hides closed sessions.
 const tableResponse=await page.request.get('http://127.0.0.1:3002/internal/staff/tables',{headers:{Authorization:'Bearer '+process.env.TABLE_STAFF_SERVICE_KEY!}});expect(tableResponse.ok()).toBeTruthy();
 const openSessions=new Set((await tableResponse.json() as {data:{session:{id:string}|null}[]}).data.flatMap(table=>table.session?[table.session.id]:[]));
 for(const order of existing){
  const response=await page.request.get('http://127.0.0.1:3003/internal/kitchen/orders/'+order.id,{headers:{Authorization:'Bearer '+process.env.ORDER_KITCHEN_SERVICE_KEY!}});expect(response.ok()).toBeTruthy();
  const source=await response.json() as {fulfillment:string;diningSessionId:string;status:string};
  const visible=!['DELIVERED','CANCELLED'].includes(source.status)&&(source.fulfillment==='TAKEAWAY'||openSessions.has(source.diningSessionId));
  await expect(page.getByTestId('ticket-'+order.id)).toHaveCount(visible?1:0);
 }
 await page.getByRole('button',{name:'Activar aviso sonoro'}).click();await expect(page.getByRole('button',{name:'Desactivar aviso sonoro'})).toHaveAttribute('aria-pressed','true');
 await page.screenshot({path:testInfo.outputPath('pase-inicial.png'),fullPage:true,animations:'disabled'});
 execFileSync(process.execPath,[resolve('../../infrastructure/order-e2e.cjs'),'prepare'],{stdio:'pipe'});const grant=JSON.parse(readFileSync(resolve('../../.cache/order-e2e.json'),'utf8')) as {qrUrl:string};
 const menu=await context.newPage();await menu.goto('http://127.0.0.1:5173/'+new URL(grant.qrUrl).hash);await menu.getByRole('searchbox').fill('lomo');await menu.getByRole('button',{name:'Agregar Lomo saltado al carrito'}).click();await menu.getByRole('button',{name:'Abrir carrito, 1 producto'}).click();const drawer=menu.getByRole('dialog');await drawer.getByLabel('Observaciones para Lomo saltado').fill('Sin cebolla · E2E cocina');await expect(drawer.getByRole('button',{name:'Revisar pedido con el servidor'})).toBeEnabled();await drawer.getByRole('button',{name:'Revisar pedido con el servidor'}).click();await expect(drawer.getByRole('button',{name:'Continuar al pago simulado',exact:true})).toBeEnabled();
 await drawer.getByRole('button',{name:'Continuar al pago simulado',exact:true}).click();const created=menu.waitForResponse(response=>response.url().endsWith('/demo-pay')&&response.request().method()==='POST');await drawer.getByRole('button',{name:'Simular pago digital'}).click();const order=(await (await created).json() as {order:{id:string}}).order;
 const ticket=page.getByTestId('ticket-'+order.id);await expect(ticket).toBeVisible({timeout:10000});await expect(ticket).toContainText('Sin cebolla · E2E cocina');await expect(page.getByText(/Nuevo pedido recibido/)).toBeVisible();await expect(ticket).toHaveCount(1);
 await ticket.getByRole('button',{name:'Iniciar preparación'}).click();await expect(ticket.getByRole('button',{name:'Marcar como listo'})).toBeVisible();
 // Lose the network; another authenticated kitchen station changes the authoritative order.
 const staffResponse=await page.request.post('/api/kitchen/auth/session',{data:{key:process.env.KITCHEN_STAFF_ACCESS_KEY!}});expect(staffResponse.status()).toBe(201);const staff=await staffResponse.json() as {token:string};
 const list=await page.request.get('/api/kitchen/tickets',{headers:{Authorization:'Bearer '+staff.token}});const current=(await list.json() as {data:{id:string;orderVersion:number}[]}).data.find(row=>row.id===order.id)!;
 await context.setOffline(true);await expect(page.getByText('Reconectando',{exact:true})).toBeVisible({timeout:15000});
 // APIRequestContext is independent of browser offline emulation.
 const ready=await page.request.post(`/api/kitchen/tickets/${order.id}/ready`,{headers:{Authorization:'Bearer '+staff.token},data:{expectedVersion:current.orderVersion}});expect(ready.status()).toBe(200);
 await context.setOffline(false);await expect(page.getByText('En vivo',{exact:true})).toBeVisible({timeout:15000});await expect(ticket.getByText('Listo para servir')).toBeVisible();
 const verified=JSON.parse(execFileSync(process.execPath,[verify,order.id],{encoding:'utf8'})) as {orderStatus:string;kitchenStatus:string;tickets:number}[];expect(verified[0]).toMatchObject({orderStatus:'READY',kitchenStatus:'READY',tickets:1});await page.screenshot({path:testInfo.outputPath('pase-listo.png'),fullPage:true,animations:'disabled'});
 await page.request.delete('/api/kitchen/auth/session',{headers:{Authorization:'Bearer '+staff.token}});await menu.close();await page.getByRole('button',{name:'Cerrar acceso'}).click();await expect(page.getByRole('heading',{name:'Acceso a cocina'})).toBeVisible();
});
