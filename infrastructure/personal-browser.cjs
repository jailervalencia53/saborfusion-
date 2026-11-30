// Integration against real running services using an isolated, temporary Gateway.
// Test passwords exist only in this process. Restaurant passwords/data are not changed.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { chromium, expect } = require('@playwright/test');
const { hashPassword } = require('../packages/admin-security/password.cjs');
require('reflect-metadata');

async function main() {
  const root = path.resolve(__dirname, '..');
  const env = require('dotenv').parse(fs.readFileSync(path.join(root, '.env')));
  const phrase = randomUUID() + ' phrase';
  const hash = await hashPassword(phrase);
  Object.assign(process.env, env, {
    NODE_ENV: 'test', PERSONAL_DB_PASSWORD:'', ADMIN_PASSWORD_HASH: hash, WAITER_PASSWORD_HASH: hash, KITCHEN_PASSWORD_HASH: hash, CASHIER_PASSWORD_HASH:hash,
    ADMIN_ALLOWED_ORIGINS: 'http://127.0.0.1:5173', ADMIN_REDIS_PREFIX: 'sf:personal-test:' + randomUUID() + ':',
    MENU_SERVICE_URL: 'http://127.0.0.1:' + (env.MENU_PORT || 3001),
    TABLE_SERVICE_URL: 'http://127.0.0.1:' + (env.TABLE_PORT || 3002),
    ORDER_SERVICE_URL: 'http://127.0.0.1:' + (env.ORDER_PORT || 3003),
    KITCHEN_SERVICE_URL: 'http://127.0.0.1:' + (env.KITCHEN_PORT || 3004),
    NOTIFICATION_SERVICE_URL: 'http://127.0.0.1:' + (env.NOTIFICATION_PORT || 3005),
    CASHIER_SERVICE_URL:'http://127.0.0.1:'+(env.CASHIER_PORT||3006),
    REDIS_HOST: '127.0.0.1', REDIS_PORT: env.REDIS_PORT || '6379',
  });
  const { NestFactory } = require('@nestjs/core');
  const { AppModule } = require('../apps/api-gateway/dist/app.module');
  const { configureApp } = require('../apps/api-gateway/dist/configure-app');
  const app = await NestFactory.create(AppModule, { logger: false });
  configureApp(app);
  let browser;
  try {
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    browser = await chromium.launch({ channel: 'msedge' });
    const output = path.join(root, '.cache', 'personal-preview'); fs.mkdirSync(output, { recursive: true });
    for (const mobile of [false, true]) {
      const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
      const page = await context.newPage(), errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/api/**', async route => {
        const url = new URL(route.request().url());
        const response = await route.fetch({ url: base + url.pathname + url.search });
        await route.fulfill({ response });
      });
      await page.goto('http://127.0.0.1:5173/personal');
      await expect(page.getByRole('heading', { name: 'Saborfusión Personal' })).toBeVisible();
      await expect(page.getByRole('radio')).toHaveCount(4);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: path.join(output, mobile ? 'personal-mobile.png' : 'personal-desktop.png'), fullPage: true });
      // Failed access never opens a staff panel.
      await page.getByLabel('Contraseña', { exact: true }).fill('incorrecta');
      await page.getByRole('button', { name: 'Entrar a mi espacio' }).click();
      await expect(page.getByRole('alert')).toContainText('Contraseña incorrecta');
      for (const role of ['Mozo', 'Administrador', 'Cocina','Caja']) {
        await page.getByRole('radio', { name: new RegExp(role) }).check();
        await page.getByLabel('Contraseña', { exact: true }).fill(phrase);
        await page.getByRole('button', { name: 'Entrar a mi espacio' }).click();
        if (role === 'Mozo') {
          await expect(page.getByRole('heading', { name: 'Panel del mozo' })).toBeVisible();
          await expect(page.getByText('10 registradas', { exact: true })).toBeVisible();
          await expect(page.locator('.tools .connection')).toContainText('En vivo', { timeout: 20000 });
          await page.getByRole('button', { name: 'Salir', exact: true }).click();
        } else if (role === 'Administrador') {
          await expect(page.getByRole('heading', { name: 'Resumen general', exact: true })).toBeVisible();
          await expect(page.getByRole('status').filter({ hasText: 'Procesando' })).toHaveCount(0);
          await page.getByRole('button', { name: 'Salir', exact: true }).click();
        } else if(role==='Caja'){
          await expect(page.getByRole('heading',{name:'Pago en proceso.'})).toBeVisible();
          await expect(page.locator('.cash-connection')).toContainText('En tiempo real',{timeout:25000});
          await page.getByRole('button',{name:/Mesas/}).click();
          await expect(page.locator('.cash-table')).toHaveCount(10);
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          await page.screenshot({path:path.join(output,mobile?'cashier-mobile.png':'cashier-desktop.png'),fullPage:true});
          await page.getByRole('button',{name:'Boletas',exact:true}).click();
          await expect(page.getByLabel('Buscar serie o número')).toBeVisible();
          await expect(page.getByText('Consultando comprobantes…',{exact:true})).toHaveCount(0);
          assert.equal(await page.locator('.cash-header .cash-tabs').count(),0);
          assert.ok(await page.locator('.cash-app').evaluate(el=>getComputedStyle(el,'::before').backgroundImage.includes('fondo1.jpg')));
          await page.screenshot({path:path.join(output,mobile?'cashier-boletas-mobile.png':'cashier-boletas-desktop.png'),fullPage:true});
          await page.getByRole('button',{name:'Salir',exact:true}).click();
        } else {
          await expect(page.getByRole('heading', { name: 'En el pase.' })).toBeVisible();
          await expect(page.locator('.kitchen-header .connection')).toContainText('En vivo', { timeout: 25000 });
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          await page.getByRole('button', { name: 'Cerrar acceso', exact: true }).click();
        }
        await expect(page.getByRole('heading', { name: 'Saborfusión Personal' })).toBeVisible();
        await expect(page.getByLabel('Contraseña', { exact: true })).toHaveValue('');
        console.log(`${mobile ? 'Celular' : 'Escritorio'}: acceso real ${role}, lectura y cierre correctos.`);
      }
      assert.deepEqual(errors, []);
      await page.unrouteAll({ behavior: 'wait' });
      await context.close();
    }
    console.log('Integración real aprobada: 4 roles en escritorio y celular, sockets de mozo/cocina activos. No se crearon ni modificaron pedidos, mesas o productos.');
  } finally { await browser?.close(); await app.close(); }
}
main().catch(error => { console.error(String(error.message).replace(/[a-f0-9]{64}/g, '[credencial omitida]')); process.exitCode = 1; });
