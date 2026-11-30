// Servidores HTTP reales con PostgreSQL _test y Redis; no usa bases del restaurante.
require('reflect-metadata');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID, randomBytes } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { hashPassword } = require('../packages/admin-security/password.cjs');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
async function main() {
  const username = 'admin-test', password = randomBytes(24).toString('hex');
  process.env.NODE_ENV = 'test'; process.env.PERSONAL_DB_PASSWORD='';
  for (const service of ['MENU', 'TABLE']) {
    const name = process.env[service + '_TEST_DB_NAME'] || process.env[service + '_DB_NAME'] + '_test';
    if (!name.endsWith('_test') || name === process.env[service + '_DB_NAME']) throw Error('Se exige una base exclusiva _test.');
    const url = new URL('postgresql://localhost');url.hostname = '127.0.0.1';url.port = process.env.POSTGRES_PORT || '15432';url.username = process.env[service + '_DB_USER'];url.password = process.env[service + '_DB_PASSWORD'];url.pathname = '/' + name;
    process.env[service + '_DATABASE_URL'] = url.toString();process.env[service + '_ADMIN_ENABLED'] = 'true';process.env[service + '_ADMIN_API_KEY'] = randomBytes(24).toString('hex');
  }
  Object.assign(process.env, { ADMIN_USERNAME: username, ADMIN_PASSWORD_HASH: await hashPassword(password), ADMIN_COOKIE_SECURE: 'false', ADMIN_ALLOWED_ORIGINS: 'http://127.0.0.1:5173', ADMIN_REDIS_PREFIX: 'sf:admin:e2e:' + randomUUID() + ':', REDIS_HOST: '127.0.0.1' });
  const apps=[];
  try {
    for (const [service, folder] of [['MENU', 'services/menu-service'], ['TABLE', 'services/table-service']]) {
      const { AppModule } = require('../' + folder + '/dist/app.module.js');const { configureApp } = require('../' + folder + '/dist/configure-app.js');
      const app = await NestFactory.create(AppModule, { logger: false });apps.push(app);configureApp(app);await app.listen(0, '127.0.0.1');process.env[service + '_SERVICE_URL'] = await app.getUrl();
    }
    const { AppModule } = require('../apps/api-gateway/dist/app.module.js');const { configureApp } = require('../apps/api-gateway/dist/configure-app.js');
    const gateway = await NestFactory.create(AppModule, { logger: false });apps.push(gateway);configureApp(gateway);await gateway.listen(0, '127.0.0.1');
    const target = await gateway.getUrl();
    const code = await new Promise((resolve,reject) => {
      const command = process.env.npm_execpath;
      if(!command)throw Error('Ejecuta mediante npm run test:admin:browser.');
      const child = spawn(process.execPath, [command, 'run', 'test:web:browser', '--', '--workers=1', 'e2e/admin.spec.ts'], { cwd: path.resolve(__dirname, '..'), env: { ...process.env, E2E_ADMIN_TARGET: target, E2E_ADMIN_PASSWORD: password, E2E_ADMIN_USERNAME: username }, stdio: 'inherit' });
      child.on('error',reject);child.on('exit',resolve);
    });
    process.exitCode = code || 0;
  } finally { for (const app of apps.reverse()) await app.close(); }
}
main().catch(error=>{console.error('Prueba administrativa fallida: '+error.message);process.exitCode=1;});
