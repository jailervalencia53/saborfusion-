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
  await page.goto('/');
  await expect(page.getByRole('heading', {name: 'Panel de mozos'})).toBeVisible();
  await page.getByLabel('Clave de acceso de mozos').fill(process.env.KITCHEN_STAFF_ACCESS_KEY!);
  await page.getByRole('button', {name: 'Ingresar'}).click();
  await expect(page.getByRole('alert')).toContainText('Clave de mozos incorrecta');
  await expect(page.getByRole('heading', {name: 'Mesas', exact: true})).toHaveCount(0);
});

test('pedido real: cocina, aviso en vivo, recuperación y entrega', async ({page, browser, request}) => {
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
  const opened = await request.post(api + '/admin/tables/' + table.id + '/sessions', {headers: admin});
  expect(opened.ok()).toBeTruthy();
  const session = await opened.json();
  try {
    for (const client of [page, reconnect]) {
      await client.goto('http://127.0.0.1:5175/');
      await client.getByLabel('Clave de acceso de mozos').fill(key);
      await client.getByRole('button', {name: 'Ingresar'}).click();
      await expect(client.getByText('En vivo', {exact: true})).toBeVisible();
      await client.getByRole('button', {name: new RegExp(display + ' ')}).click();
      await expect(client.getByText(/Sesión activa desde/)).toBeVisible();
      expect(await client.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.getByRole('button', {name: 'Activar sonido'}).click();
    await expect(page.getByRole('button', {name: 'Silenciar avisos'})).toHaveAttribute('aria-pressed', 'true');
    const grantResponse = await request.post(api + '/admin/tables/' + table.id + '/sessions/' + session.id + '/grants', {headers: admin, data: {fulfillment: 'DINE_IN'}});
    expect(grantResponse.ok()).toBeTruthy();
    const grant = await grantResponse.json();
    const menu = await (await request.get(api + '/products?limit=100')).json();
    const product = menu.data.find((item: {available: boolean}) => item.available);
    const data = {fulfillment: 'DINE_IN', notes: 'Prueba automatizada de mozos', items: [{productId: product.id, quantity: 2, notes: 'Sin sal'}]};
    const quote = await (await request.post(api + '/orders/quote', {headers: bearer(grant.token), data})).json();
    const created = await request.post(api + '/orders', {headers: {...bearer(grant.token), 'Idempotency-Key': randomUUID()}, data: {...data, quoteHash: quote.quoteHash}});
    expect(created.ok()).toBeTruthy();
    const {order} = await created.json();
    const suffix = order.id.slice(0, 8);
    const card = page.locator('.order').filter({hasText: suffix});
    const kitchenAuth = bearer(kitchen.token);
    const staffAuth = bearer(staff.token);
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
    expect((await request.patch(api + '/staff/orders/' + order.id + '/deliver', {headers: staffAuth})).status()).toBe(409);
    await reconnect.reload();
    await reconnect.getByLabel('Clave de acceso de mozos').fill(key);
    await reconnect.getByRole('button', {name: 'Ingresar'}).click();
    await expect(notification(reconnect)).toHaveCount(1);
    await page.getByRole('button', {name: 'Salir'}).click();
    await expect(page.getByLabel('Clave de acceso de mozos')).toBeVisible();
  } finally {
    await second.close();
    await request.post(api + '/admin/tables/' + table.id + '/sessions/' + session.id + '/close', {headers: admin});
    if (staff.token) await request.delete(api + '/staff/auth/session', {headers: bearer(staff.token)});
    if (kitchen.token) await request.delete(api + '/kitchen/auth/session', {headers: bearer(kitchen.token)});
  }
});
