import { test,expect } from '@playwright/test';
import { io } from 'socket.io-client';
import { randomUUID } from 'node:crypto';
import { readFileSync,writeFileSync,mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
process.loadEnvFile(resolve('../../.env'));
test.use({trace:'off',screenshot:'off',video:'off',baseURL:process.env.E2E_MENU_BASE_URL||'http://127.0.0.1:5173'});
test('seguimiento privado: pago, cocina, dos clientes, varios pedidos, reconexión y entrega',async({page,browser,request,baseURL},testInfo)=>{
 test.setTimeout(150000);const api='http://127.0.0.1:3000/api';const bearer=(token:string)=>({Authorization:'Bearer '+token});
 const staff=await (await request.post(api+'/staff/auth/session',{data:{key:process.env.STAFF_ACCESS_KEY}})).json();const kitchen=await (await request.post(api+'/kitchen/auth/session',{data:{key:process.env.KITCHEN_STAFF_ACCESS_KEY}})).json();
 const tables=(await (await request.get(api+'/staff/tables',{headers:bearer(staff.token)})).json()).data;
 const index=JSON.parse(readFileSync(resolve('../../qr-exports/index.json'),'utf8'));let table:{id:string;number:number}|undefined,qr:string|undefined;
 for(const row of [...tables].reverse().filter(row=>row.active&&row.status==='AVAILABLE')){const entry=index.tables.find((entry:{number:number})=>entry.number===row.number);if(!entry)continue;const token=new URLSearchParams(new URL(entry.url).hash.slice(1)).get('qr')!;if((await request.post(api+'/tables/resolve',{data:{token}})).ok()){table=row;qr=token;break;}}
 expect(table,'Se necesita una mesa libre con QR vigente').toBeTruthy();let sessionId='';
 const second=await browser.newContext({viewport:{width:390,height:844}}),waiterContext=await browser.newContext({viewport:{width:1000,height:1000}});const b=await second.newPage(),waiter=await waiterContext.newPage();
 let privateSocket:ReturnType<typeof io>|undefined,frames=0,cut:(()=>void)|undefined;const privateEvents:string[]=[];const createdIds:string[]=[];
 page.on('websocket',socket=>socket.on('framereceived',frame=>{if(String(frame.payload).includes('customer.order.changed'))frames++;}));
 await page.routeWebSocket('**/staff/socket.io/**',socket=>{const server=socket.connectToServer();cut=()=>{socket.close();server.close();};});
 const snapshot=(id:string,token:string)=>request.get(api+'/orders/'+id+'/tracking',{headers:bearer(token)});
 async function create(token:string,notes:string){
  const products=await (await request.get(api+'/products?limit=100')).json();const product=products.data.find((p:{available:boolean})=>p.available);const body={fulfillment:'DINE_IN',notes,items:[{productId:product.id,quantity:1,notes:'Sin sal'}]};
  const quote=await (await request.post(api+'/orders/quote',{headers:bearer(token),data:body})).json();
  const pending=await request.post(api+'/orders/checkouts',{headers:{...bearer(token),'Idempotency-Key':randomUUID()},data:{...body,quoteHash:quote.quoteHash,method:'DEMO_DIGITAL'}});expect(pending.ok()).toBeTruthy();
  const payment=await pending.json();const paid=await request.post(api+`/orders/checkouts/${payment.checkout.id}/demo-pay`,{headers:bearer(token)});expect(paid.ok()).toBeTruthy();const value=await paid.json();createdIds.push(value.order.id);return value.order.id as string;
 }
 async function ticket(id:string){await expect.poll(async()=>{const result=await request.get(api+'/kitchen/tickets',{headers:bearer(kitchen.token)});return (await result.json()).data?.find((row:{id:string})=>row.id===id)?.orderVersion;},{timeout:20000}).toBe(0);}
 async function prepare(id:string){await ticket(id);expect((await request.post(api+`/kitchen/tickets/${id}/start`,{headers:bearer(kitchen.token),data:{expectedVersion:0}})).ok()).toBeTruthy();}
 async function ready(id:string){expect((await request.post(api+`/kitchen/tickets/${id}/ready`,{headers:bearer(kitchen.token),data:{expectedVersion:1}})).ok()).toBeTruthy();}
 try{
  const opened=await request.post(api+`/staff/tables/${table!.id}/sessions`,{headers:bearer(staff.token),data:{guestCount:2}});expect(opened.ok()).toBeTruthy();sessionId=(await opened.json()).id;
  const entry='/?table=999&sessionId=forged#qr='+qr;await page.goto(entry);await expect(page.getByText(/Mesa \d+ activa/)).toBeVisible();
  await page.getByRole('searchbox').fill('lomo');await page.getByRole('button',{name:'Agregar Lomo saltado al carrito'}).click();await page.getByRole('button',{name:'Abrir carrito, 1 producto'}).click();
  const cart=page.getByRole('dialog');await cart.getByLabel('Observaciones para Lomo saltado').fill('Sin cebolla - seguimiento');await cart.getByRole('button',{name:'Revisar pedido'}).click();await expect(cart.getByRole('button',{name:'Continuar al pago simulado'})).toBeEnabled();await cart.getByRole('button',{name:'Continuar al pago simulado'}).click();
  const paymentResponse=page.waitForResponse(response=>response.url().endsWith('/demo-pay'));await cart.getByRole('button',{name:'Simular pago digital'}).click();const first=(await (await paymentResponse).json()).order.id as string;createdIds.push(first);
  await cart.getByRole('button',{name:'Ver seguimiento de mi pedido'}).click();await expect(page.getByRole('heading',{name:'Mis pedidos',exact:true})).toBeVisible();const firstCard=page.getByTestId('customer-order-'+first);
  await expect(firstCard).toBeVisible();await expect(firstCard).toContainText('Total pagado');await expect(firstCard).toContainText('Sin cebolla - seguimiento');await expect(firstCard.locator('li[aria-current=step]')).toContainText('Recibido en cocina',{timeout:8000});
  const tokenA=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('saborfusion.customer.v1')!).token as string);
  await b.goto(baseURL+entry);await expect(b.getByText(/Mesa \d+ activa/)).toBeVisible();const tokenB=await b.evaluate(()=>JSON.parse(sessionStorage.getItem('saborfusion.customer.v1')!).token as string);expect(tokenB).not.toBe(tokenA);
  await b.getByRole('button',{name:'Mis pedidos',exact:true}).click();await expect(b.getByRole('heading',{name:'Aún no tienes pedidos'})).toBeVisible();
  privateSocket=io(baseURL+'/customer',{path:'/staff/socket.io',auth:{token:tokenB},transports:['websocket'],extraHeaders:{Origin:baseURL!},reconnection:false,autoConnect:false});
  await new Promise<void>((resolve,reject)=>{privateSocket!.once('connect',resolve);privateSocket!.once('connect_error',reject);privateSocket!.connect();});privateSocket.on('customer.order.changed',(value:{orderId:string})=>privateEvents.push(value.orderId));
  const forged=await new Promise<{ok:boolean}>(resolve=>privateSocket!.emit('customer.subscribe',first,resolve));expect(forged.ok).toBe(false);
  expect((await snapshot(first,tokenB)).status()).toBe(404);expect((await request.get(api+'/orders?tableId='+table!.id,{headers:bearer(tokenB)})).status()).toBe(400);
  const a2=await create(tokenA,'Segunda selección mismo cliente');await expect(page.getByTestId('customer-order-'+a2)).toBeVisible({timeout:8000});await expect(b.getByTestId('customer-order-'+a2)).toHaveCount(0);
  const b1=await create(tokenB,'Selección privada del segundo cliente');await expect(b.getByTestId('customer-order-'+b1)).toBeVisible({timeout:8000});await expect(page.getByTestId('customer-order-'+b1)).toHaveCount(0);
  const before=frames;await prepare(first);await expect(firstCard.locator('.tracking-state')).toHaveText('En preparación',{timeout:8000});expect(frames).toBeGreaterThan(before);
  await page.context().setOffline(true);cut?.();await expect(page.getByText('Sin conexión en vivo',{exact:true})).toBeVisible({timeout:10000});await ready(first);await page.context().setOffline(false);
  await expect(firstCard.locator('.tracking-state')).toHaveText('Listo',{timeout:15000});await expect(page.getByText('En vivo',{exact:true})).toBeVisible();
  await waiter.goto('http://127.0.0.1:5173/mozo');await waiter.getByLabel('Clave de acceso del mozo').fill(process.env.STAFF_ACCESS_KEY!);await waiter.getByRole('button',{name:'Ingresar'}).click();await expect(waiter.getByText('En vivo',{exact:true})).toBeVisible();await waiter.getByRole('region',{name:'Mesas',exact:true}).getByRole('button',{name:new RegExp('Mesa '+String(table!.number).padStart(2,'0')+' ')}).click();
  const delivery=waiter.locator('.order').filter({hasText:first.slice(0,8)});await delivery.getByRole('button',{name:'Marcar entregado'}).click();const frameBeforeDelivery=frames;await delivery.getByRole('button',{name:'Confirmar entrega'}).click();await expect(firstCard.locator('.tracking-state')).toHaveText('Entregado',{timeout:8000});expect(frames).toBeGreaterThan(frameBeforeDelivery);
  await firstCard.getByText('Historial registrado',{exact:true}).click();await expect(firstCard.locator('.tracking-history')).toContainText('Entregado');
  for(const id of [a2,b1]){await prepare(id);await ready(id);expect((await request.patch(api+`/staff/orders/${id}/deliver`,{headers:bearer(staff.token)})).ok()).toBeTruthy();}
  expect(privateEvents).not.toContain(first);expect(privateEvents).not.toContain(a2);
  expect((await request.post(api+`/staff/tables/${table!.id}/sessions/${sessionId}/close`,{headers:bearer(staff.token)})).ok()).toBeTruthy();sessionId='';
  await page.reload();await page.getByRole('button',{name:'Mis pedidos',exact:true}).click();await expect(page.getByTestId('customer-order-'+first)).toBeVisible();await expect(page.getByTestId('customer-order-'+a2)).toBeVisible();await expect(page.getByTestId('customer-order-'+b1)).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.getByRole('dialog').screenshot({path:testInfo.outputPath('mis-pedidos.png')});
  const results=[];for(const id of createdIds){const response=await snapshot(id,id===b1?tokenB:tokenA);expect(response.ok()).toBeTruthy();const row=await response.json();expect(row.status).toBe('DELIVERED');expect(row.history.map((entry:{status:string})=>entry.status)).toEqual(['PENDING','PREPARING','READY','DELIVERED']);expect(row.kitchen.receivedAt).toBeTruthy();results.push({id,status:row.status,version:row.version,history:row.history,kitchen:row.kitchen});}
  mkdirSync(resolve('../../.cache/step10-tracking-20261129'),{recursive:true});writeFileSync(resolve('../../.cache/step10-tracking-20261129/e2e.json'),JSON.stringify({orders:results,privateFrames:frames,foreignEvents:privateEvents.filter(id=>id===first||id===a2).length},null,2));
 }finally{
  await page.context().setOffline(false);privateSocket?.disconnect();if(sessionId)await request.post(api+`/staff/tables/${table!.id}/sessions/${sessionId}/close`,{headers:bearer(staff.token)});
  await request.delete(api+'/staff/auth/session',{headers:bearer(staff.token)});await request.delete(api+'/kitchen/auth/session',{headers:bearer(kitchen.token)});await second.close();await waiterContext.close();
 }
});
