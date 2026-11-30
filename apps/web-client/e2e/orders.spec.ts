import { test,expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync,writeFileSync,mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';

process.loadEnvFile(resolve('../../.env'));
test.use({trace:'off',screenshot:'off',video:'off',baseURL:process.env.E2E_MENU_BASE_URL||'http://127.0.0.1:5173'});
test('QR sin códigos, pago digital recuperable y efectivo del mozo antes de cocina',async({page,browser,request},testInfo)=>{
 test.setTimeout(120000);
 const api='http://127.0.0.1:3000/api',bearer=(token:string)=>({Authorization:'Bearer '+token});
 const login=await request.post(api+'/staff/auth/session',{data:{key:process.env.STAFF_ACCESS_KEY}});expect(login.ok()).toBeTruthy();const staff=await login.json();const headers=bearer(staff.token);
 const kitchen=await (await request.post(api+'/kitchen/auth/session',{data:{key:process.env.KITCHEN_STAFF_ACCESS_KEY}})).json();const kitchenHeaders=bearer(kitchen.token);
 const tables=(await (await request.get(api+'/staff/tables',{headers})).json()).data as {id:string;number:number;status:string;active:boolean}[];
 const index=JSON.parse(readFileSync(resolve('../../qr-exports/index.json'),'utf8')) as {tables:{number:number;url:string}[]};
 let table:typeof tables[number]|undefined;let qr:string|undefined;
 for(const candidate of [...tables].reverse().filter(row=>row.active&&row.status==='AVAILABLE')){
  const link=index.tables.find(row=>row.number===candidate.number);if(!link)continue;
  const token=new URLSearchParams(new URL(link.url).hash.slice(1)).get('qr')!;
  if((await request.post(api+'/tables/resolve',{data:{token}})).ok()){table=candidate;qr=token;break;}
 }
 expect(table,'Se necesita una mesa disponible con QR vigente; no se regeneran QR').toBeTruthy();expect(qr).toBeTruthy();
 const waiterContext=await browser.newContext({viewport:{width:820,height:1000}});const waiter=await waiterContext.newPage();let sessionId='';
 const saved:unknown[]=[];
 const inspect=(id:string)=>JSON.parse(execFileSync(process.execPath,[resolve('../../infrastructure/verify-checkout.cjs'),id],{encoding:'utf8'}));
 async function finish(orderId:string){
  await expect.poll(async()=>{const payload=await (await request.get(api+'/kitchen/tickets',{headers:kitchenHeaders})).json();return payload.data?.find((ticket:{id:string})=>ticket.id===orderId)?.orderVersion;},{timeout:20000}).toBe(0);
  expect((await request.post(api+`/kitchen/tickets/${orderId}/start`,{headers:kitchenHeaders,data:{expectedVersion:0}})).ok()).toBeTruthy();
  expect((await request.post(api+`/kitchen/tickets/${orderId}/ready`,{headers:kitchenHeaders,data:{expectedVersion:1}})).ok()).toBeTruthy();
  expect((await request.patch(api+`/staff/orders/${orderId}/deliver`,{headers})).ok()).toBeTruthy();
 }
 try{
  await page.goto('/?table=999&sessionId=forged#qr='+qr);
  await expect(page.getByRole('heading',{name:new RegExp('Mesa '+String(table!.number).padStart(2,'0'))})).toBeVisible();
  expect((await request.post(api+'/tables/customer-session',{data:{qrToken:qr,clientToken:randomBytes(32).toString('hex')}})).status()).toBe(409);
  const opened=await request.post(api+`/staff/tables/${table!.id}/sessions`,{headers,data:{guestCount:2}});expect(opened.ok()).toBeTruthy();sessionId=(await opened.json()).id;
  await page.reload();await expect(page.getByText(/Mesa \d+ activa/)).toBeVisible();
  await waiter.goto('http://127.0.0.1:5173/mozo');await waiter.getByLabel('Clave de acceso del mozo').fill(process.env.STAFF_ACCESS_KEY!);await waiter.getByRole('button',{name:'Ingresar'}).click();await expect(waiter.getByText('En vivo',{exact:true})).toBeVisible();
  await waiter.getByRole('region',{name:'Mesas',exact:true}).getByRole('button',{name:new RegExp('Mesa '+String(table!.number).padStart(2,'0')+' ')}).click();
  for(const method of ['DEMO_DIGITAL','CASH']){
   await page.getByRole('searchbox').fill('lomo');await page.getByRole('button',{name:'Agregar Lomo saltado al carrito'}).click();await page.getByRole('button',{name:'Abrir carrito, 1 producto'}).click();
   const drawer=page.getByRole('dialog');await expect(drawer.getByLabel('Código de cliente entregado por el personal')).toHaveCount(0);await drawer.getByLabel('Observaciones para Lomo saltado').fill('Prueba QR y pago '+method);
   await expect(drawer.getByRole('button',{name:'Revisar pedido'})).toBeEnabled();await drawer.getByRole('button',{name:'Revisar pedido'}).click();
   if(method==='CASH')await drawer.getByLabel('Efectivo con el personal').check();
   const createdResponse=page.waitForResponse(response=>response.url().endsWith('/api/orders/checkouts')&&response.request().method()==='POST');
   await drawer.getByRole('button',{name:method==='CASH'?'Solicitar pago en efectivo':'Continuar al pago simulado'}).click();const created=await (await createdResponse).json();const paymentId=created.checkout.id as string;
   await expect(drawer.getByText(new RegExp('Solicitud '+paymentId.slice(0,8)))).toBeVisible();
   const before=inspect(paymentId);expect(before).toMatchObject({status:'PENDING',orderId:null,events:0});
   expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('saborfusion.cart.v1')!).items.length)).toBe(1);
   if(method==='DEMO_DIGITAL'){
    let committedOrder='';await page.route('**/api/orders/checkouts/*/demo-pay',async route=>{const response=await route.fetch();expect(response.ok()).toBeTruthy();committedOrder=(await response.json()).order.id;await route.abort('failed');});
    await drawer.getByRole('button',{name:'Simular pago digital'}).click();await expect(drawer.getByRole('alert')).toContainText('Sin respuesta');expect(committedOrder).toBeTruthy();
    await page.unroute('**/api/orders/checkouts/*/demo-pay');await page.reload();await page.getByRole('button',{name:'Abrir carrito, 1 producto'}).click();
    await drawer.getByRole('button',{name:'Recuperar estado del pago'}).click();await expect(drawer.getByText(committedOrder,{exact:true})).toBeVisible();
   }else{
    await expect(drawer.getByText(/Esperando al mozo/)).toBeVisible();expect((await request.post(api+`/orders/checkouts/${paymentId}/demo-pay`,{headers:bearer(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('saborfusion.customer.v1')!).token))})).status()).toBe(409);
    await waiter.getByRole('button',{name:'Actualizar',exact:true}).click();const cash=waiter.locator('.cash-request').filter({hasText:paymentId.slice(0,8)});await expect(cash).toBeVisible();await expect(waiter.getByRole('button',{name:'Cerrar mesa',exact:true})).toBeDisabled();
    expect((await request.post(api+`/staff/tables/${table!.id}/sessions/${sessionId}/close`,{headers})).status()).toBe(409);
    const received=Number(created.checkout.totalCents)+1000;await cash.getByLabel('Efectivo recibido en soles').fill(`${Math.floor(received/100)}.${String(received%100).padStart(2,'0')}`);await expect(cash.getByText('S/ 10.00',{exact:true})).toBeVisible();
    await cash.getByRole('button',{name:'Registrar efectivo'}).click();await cash.getByRole('button',{name:'Confirmar efectivo recibido'}).click();
   }
   await expect(drawer.getByRole('heading',{name:'Pedido guardado'})).toBeVisible({timeout:15000});expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('saborfusion.cart.v1')!).items.length)).toBe(0);
   const paid=inspect(paymentId);expect(paid.status).toBe('PAID');expect(paid.events).toBe(1);expect(paid.orderId).toBeTruthy();
   const otherToken=randomBytes(32).toString('hex');expect((await request.post(api+'/tables/customer-session',{data:{qrToken:qr,clientToken:otherToken}})).ok()).toBeTruthy();
   expect((await request.get(api+`/orders/checkouts/${paymentId}`,{headers:bearer(otherToken)})).status()).toBe(404);expect((await request.get(api+'/orders/'+paid.orderId,{headers:bearer(otherToken)})).status()).toBe(404);
   await finish(paid.orderId);saved.push(inspect(paymentId));
   await page.screenshot({path:testInfo.outputPath('pago-'+method+'.png'),fullPage:true});await page.keyboard.press('Escape');
  }
  expect((await request.post(api+`/staff/tables/${table!.id}/sessions/${sessionId}/close`,{headers})).ok()).toBeTruthy();sessionId='';
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  mkdirSync(resolve('../../.cache/qr-payments-20261129'),{recursive:true});writeFileSync(resolve('../../.cache/qr-payments-20261129/e2e-'+testInfo.project.name+'.json'),JSON.stringify(saved,null,2));
 }finally{
  if(sessionId)await request.post(api+`/staff/tables/${table!.id}/sessions/${sessionId}/close`,{headers});
  await request.delete(api+'/staff/auth/session',{headers});await request.delete(api+'/kitchen/auth/session',{headers:kitchenHeaders});await waiterContext.close();
 }
});
