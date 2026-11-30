import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

process.loadEnvFile(resolve(import.meta.dirname, '../../../.env'));
const api = 'http://127.0.0.1:3000/api';
const bearer = (key: string) => ({Authorization: 'Bearer ' + key});

test('el panel filtra el acceso al rol mozo', async ({page, request}) => {
  expect((await request.get(api + '/staff/tables')).status()).toBe(401);
  expect((await request.get(api + '/staff/notifications')).status()).toBe(401);
  expect((await request.patch(api + '/staff/orders/' + randomUUID() + '/deliver')).status()).toBe(401);
  expect((await request.post(api+'/staff/tables/'+randomUUID()+'/sessions',{data:{guestCount:2}})).status()).toBe(401);
  expect((await request.post(api+'/staff/tables/'+randomUUID()+'/sessions/'+randomUUID()+'/close')).status()).toBe(401);
  await page.goto('/mozo');
  await expect(page.getByRole('heading', {name: 'Panel del mozo'})).toBeVisible();
  await page.getByLabel('Clave de acceso del mozo').fill(process.env.KITCHEN_STAFF_ACCESS_KEY!);
  await page.getByRole('button', {name: 'Ingresar'}).click();
  await expect(page.getByRole('alert')).toContainText('Clave de mozos incorrecta');
  await expect(page.getByRole('heading', {name: 'Mesas', exact: true})).toHaveCount(0);
});

test('las direcciones anteriores llegan al mismo panel sin controles administrativos',async({page})=>{
  for(const url of ['/admin/tables','http://127.0.0.1:5175/']){
    await page.goto(url);await expect(page).toHaveURL('http://127.0.0.1:5173/mozo');
    await expect(page.getByRole('heading',{name:'Panel del mozo'})).toBeVisible();
    await expect(page.getByLabel('Clave administrativa de mesas')).toHaveCount(0);
    await expect(page.getByRole('button',{name:/Crear mesa|Generar QR|Guardar capacidad/})).toHaveCount(0);
  }
});

test('pedido real: cocina, aviso en vivo, recuperación y entrega', async ({page, browser, request},testInfo) => {
  test.skip(process.env.STAFF_E2E_WRITE !== '1', 'Requiere una mesa libre y deja un pedido de prueba entregado en la base local');
  const admin = bearer(process.env.TABLE_ADMIN_API_KEY!);
  const tables = (await (await request.get(api + '/admin/tables', {headers: admin})).json()).data;
  const table = [...tables].reverse().find(value => value.active && value.status === 'AVAILABLE');
  expect(table, 'Se necesita una mesa activa disponible').toBeTruthy();
  const display = 'Mesa ' + String(table.number).padStart(2, '0');
  const second = await browser.newContext({viewport: {width: 820, height: 1000}});
  const reconnect = await second.newPage();
  let disconnectSocket: (() => void) | undefined;
  await reconnect.routeWebSocket('**/staff/socket.io/**', socket => {
    const server = socket.connectToServer();
    disconnectSocket = () => { socket.close(); server.close(); };
  });
  const key = process.env.STAFF_ACCESS_KEY!;
  const staff = await (await request.post(api + '/staff/auth/session', {data: {key}})).json();
  const kitchen = await (await request.post(api + '/kitchen/auth/session', {data: {key: process.env.KITCHEN_STAFF_ACCESS_KEY}})).json();
  let session:{id:string}|undefined;
  try {
    for (const client of [page, reconnect]) {
      await client.goto('http://127.0.0.1:5173/mozo');
      await client.getByLabel('Clave de acceso del mozo').fill(key);
      await client.getByRole('button', {name: 'Ingresar'}).click();
      await expect(client.getByText('En vivo', {exact: true})).toBeVisible();
      await client.getByRole('region',{name:'Mesas',exact:true}).getByRole('button', {name: new RegExp(display + ' ')}).click();
      expect(await client.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    const staffAuth=bearer(staff.token);
    expect((await request.post(api+`/staff/tables/${table.id}/sessions`,{headers:staffAuth,data:{guestCount:table.capacity+1}})).status()).toBe(409);
    expect((await request.post(api+`/staff/tables/${table.id}/sessions`,{headers:bearer(kitchen.token),data:{guestCount:2}})).status()).toBe(401);
    expect((await request.patch(api+'/admin/tables/'+table.id,{headers:staffAuth,data:{capacity:8}})).status()).toBe(401);
    await page.getByLabel('Personas en mesa '+String(table.number).padStart(2,'0')).fill('2');
    await page.getByRole('button',{name:'Abrir mesa',exact:true}).click();
    await expect(page.getByText('2 personas en esta visita')).toBeVisible();
    await expect(reconnect.getByText('2 personas en esta visita')).toBeVisible();
    const refreshed=(await (await request.get(api+'/staff/tables',{headers:staffAuth})).json()).data;
    session=refreshed.find((value:{id:string})=>value.id===table.id).session;
    expect(session).toBeTruthy();
    await page.getByRole('button', {name: 'Activar sonido'}).click();
    await expect(page.getByRole('button', {name: 'Silenciar avisos'})).toHaveAttribute('aria-pressed', 'true');
    // Technical fixture for assisted credentials; order creation still requires payment.
    const grantResponse = await request.post(api + '/admin/tables/' + table.id + '/sessions/' + session!.id + '/grants', {headers: admin, data: {fulfillment: 'DINE_IN'}});
    expect(grantResponse.ok()).toBeTruthy();
    const grant = await grantResponse.json();
    const menu = await (await request.get(api + '/products?limit=100')).json();
    const product = menu.data.find((item: {available: boolean}) => item.available);
    const data = {fulfillment: 'DINE_IN', notes: 'Prueba automatizada de mozos', items: [{productId: product.id, quantity: 2, notes: 'Sin sal'}]};
    const quote = await (await request.post(api + '/orders/quote', {headers: bearer(grant.token), data})).json();
    const created = await request.post(api + '/orders/checkouts', {headers: {...bearer(grant.token), 'Idempotency-Key': randomUUID()}, data: {...data, quoteHash: quote.quoteHash, method:'DEMO_DIGITAL'}});
    expect(created.ok()).toBeTruthy();
    const checkout=await created.json();const payment=await request.post(api+'/orders/checkouts/'+checkout.checkout.id+'/demo-pay',{headers:bearer(grant.token)});expect(payment.ok()).toBeTruthy();const {order}=await payment.json();
    const suffix = order.id.slice(0, 8);
    const card = page.locator('.order').filter({hasText: suffix});
    const kitchenAuth = bearer(kitchen.token);
    expect((await request.post(api+`/staff/tables/${table.id}/sessions/${session!.id}/close`,{headers:staffAuth})).status()).toBe(409);
    await page.getByRole('button',{name:'Actualizar',exact:true}).click();
    await expect(card).toBeVisible();
    await expect(page.getByRole('button',{name:'Cerrar mesa',exact:true})).toBeDisabled();
    expect((await request.patch(api + '/staff/orders/' + order.id + '/deliver', {headers: staffAuth})).status()).toBe(409);
    expect((await request.patch(api + '/staff/orders/' + order.id + '/deliver', {headers: kitchenAuth})).status()).toBe(401);
    await expect.poll(async () => {
      const result = await request.get(api + '/kitchen/tickets', {headers: kitchenAuth});
      const payload = await result.json();
      return payload.data?.find((ticket: {id: string}) => ticket.id === order.id)?.orderVersion;
    }, {timeout: 20000}).toBe(0);
    const kitchenUrl = api + '/kitchen/tickets/' + order.id;
    expect((await request.post(kitchenUrl + '/start', {headers: kitchenAuth, data: {expectedVersion: 0}})).ok()).toBeTruthy();
    await second.setOffline(true);
    expect(disconnectSocket).toBeDefined();
    disconnectSocket?.();
    await expect(reconnect.getByText('Conexión perdida', {exact: true})).toBeVisible({timeout: 35000});

    expect((await request.post(kitchenUrl + '/ready', {headers: kitchenAuth, data: {expectedVersion: 1}})).ok()).toBeTruthy();
    const notification = (client: typeof page) => client.locator('.notices li').filter({hasText: suffix});
    await expect(notification(page)).toHaveCount(1, {timeout: 20000});
    await expect(card).toContainText('2 × ' + product.name);
    await expect(card).toContainText('Sin sal');
    await expect(card).toContainText('Prueba automatizada de mozos');
    await second.setOffline(false);
    await expect(reconnect.getByText('En vivo', {exact: true})).toBeVisible({timeout: 20000});
    await expect(notification(reconnect)).toHaveCount(1, {timeout: 20000});
    await card.getByRole('button', {name: 'Marcar entregado'}).click();
    await card.getByRole('button', {name: 'Confirmar entrega'}).click();
    await expect(card.getByText('Entregado', {exact: true})).toBeVisible();
    await expect(reconnect.locator('.order').filter({hasText: suffix}).getByText('Entregado', {exact: true})).toBeVisible();
    await page.getByRole('button',{name:'Cerrar mesa',exact:true}).click();
    await page.getByRole('button',{name:'Confirmar cierre de mesa'}).click();
    await expect(page.getByRole('button',{name:'Abrir mesa',exact:true})).toBeVisible();
    await page.getByRole('button',{name:/Pedidos anteriores/}).click();
    await expect(card.getByText('Entregado',{exact:true})).toBeVisible();
    await page.screenshot({path:testInfo.outputPath('panel-mozos-entrega.png'),fullPage:true});
    expect((await request.patch(api + '/staff/orders/' + order.id + '/deliver', {headers: staffAuth})).status()).toBe(409);
    await reconnect.reload();
    await reconnect.getByLabel('Clave de acceso del mozo').fill(key);
    await reconnect.getByRole('button', {name: 'Ingresar'}).click();
    await expect(notification(reconnect)).toHaveCount(1);
    await page.getByRole('button', {name: 'Salir'}).click();
    await expect(page.getByLabel('Clave de acceso del mozo')).toBeVisible();
  } finally {
    await second.close();
    // Do not force-close a visit if a failed test left an unfinished order.
    if(session)await request.post(api + '/staff/tables/' + table.id + '/sessions/' + session.id + '/close', {headers: bearer(staff.token)});
    if (staff.token) await request.delete(api + '/staff/auth/session', {headers: bearer(staff.token)});
    if (kitchen.token) await request.delete(api + '/kitchen/auth/session', {headers: bearer(kitchen.token)});
  }
});
