'use strict';
// Make a separate server environment; never edit the local development .env.
const fs = require('node:fs');
const path = require('node:path');
const {parse} = require('dotenv');

function serverEnvironment(source, hostname) {
  if (!/^[a-z0-9-]+\.chilecentral\.cloudapp\.azure\.com$/.test(hostname)) {
    throw Error('Usa el nombre DNS completo de Azure en Chile Central.');
  }
  const values = parse(source);
  const origin = 'https://' + hostname;
  Object.assign(values, {
    COMPOSE_PROJECT_NAME: 'saborfusion-azure', NODE_ENV: 'production',
    PUBLIC_HOST: hostname, PORT: '3000', MENU_PORT: '3001', TABLE_PORT: '3002',
    ORDER_PORT: '3003', KITCHEN_PORT: '3004', NOTIFICATION_PORT: '3005', CASHIER_PORT: '3006',
    ADMIN_COOKIE_SECURE: 'true', TABLE_PUBLIC_MENU_URL: origin + '/',
    OLLAMA_BASE_URL: 'http://ollama:11434', OLLAMA_MODEL: 'qwen3:4b',
  });
  for (const key of ['CORS_ORIGINS','ADMIN_ALLOWED_ORIGINS','STAFF_ALLOWED_ORIGINS',
    'CUSTOMER_ALLOWED_ORIGINS','KITCHEN_ALLOWED_ORIGINS','CASHIER_ALLOWED_ORIGINS']) values[key] = origin;
  // Literal quoting prevents Compose from expanding '$' in password hashes.
  return Object.entries(values).map(([key,value]) => {
    if (/[\r\n\0]/.test(value)) throw Error('Variable multilínea no admitida: ' + key);
    return key + "='" + value.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
  }).join('\n') + '\n';
}

if (require.main === module) {
  try {
    const root = path.resolve(__dirname, '../..');
    const target = path.join(root, '.env.azure');
    const result = serverEnvironment(fs.readFileSync(path.join(root, '.env'), 'utf8'), process.argv[2] || '');
    fs.writeFileSync(target, result, {flag:'wx', mode:0o600});
    console.log('.env.azure preparado; .env local intacto. No se imprimen credenciales.');
  } catch (error) {
    console.error(error.code === 'EEXIST' ? '.env.azure ya existe: no se sobrescribió.' : error.message);
    process.exitCode = 1;
  }
}
module.exports = {serverEnvironment};
