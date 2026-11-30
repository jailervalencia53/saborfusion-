const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '..');
const envPath = path.join(root, '.env');
const existing = fs.existsSync(envPath);
const original = fs.readFileSync(
  existing ? envPath : path.join(root, '.env.example'),
  'utf8',
);
let content = original;
// Incorporar variables nuevas sin reemplazar credenciales o preferencias existentes.
for (const line of fs.readFileSync(path.join(root, '.env.example'), 'utf8').split(/\r?\n/)) {
  const match = /^([A-Z_][A-Z_0-9]*)=/.exec(line);
  if (match && !new RegExp(`^${match[1]}=`, 'm').test(content)) content += `\n${line}`;
}

for (const key of ['PERSONAL_DB_PASSWORD','CASHIER_DB_PASSWORD','CASHIER_ACCESS_KEY','CASHIER_ORDER_SERVICE_KEY','POSTGRES_PASSWORD', 'REDIS_PASSWORD', 'RABBITMQ_PASSWORD', 'MENU_DB_PASSWORD', 'MENU_ADMIN_API_KEY', 'TABLE_DB_PASSWORD', 'TABLE_ADMIN_API_KEY','TABLE_ORDER_SERVICE_KEY','ORDER_DB_PASSWORD','ORDER_MANAGER_API_KEY','ORDER_PREPARER_API_KEY','ORDER_DELIVERY_API_KEY','ORDER_KITCHEN_SERVICE_KEY','KITCHEN_DB_PASSWORD','KITCHEN_STAFF_ACCESS_KEY','NOTIFICATION_DB_PASSWORD','STAFF_ACCESS_KEY','ORDER_STAFF_SERVICE_KEY','TABLE_STAFF_SERVICE_KEY','TABLE_WAITER_SERVICE_KEY','ORDER_NOTIFICATION_SERVICE_KEY','KITCHEN_TRACKING_SERVICE_KEY','BILLING_ADMIN_SERVICE_KEY','BILLING_STAFF_SERVICE_KEY']) {
  content = content.replace(
    new RegExp(`^${key}=[ \\t]*\\r?$`, 'm'),
    () => `${key}=${crypto.randomBytes(24).toString('hex')}`,
  );
}

for(const key of ['PERSONAL_CREDENTIAL_KEY','TABLE_QR_STORAGE_KEY']) content=content.replace(new RegExp('^'+key+'=[ \\t]*\\r?$','m'),()=>key+'='+crypto.randomBytes(32).toString('hex'));

if (!existing || content !== original) {
  fs.writeFileSync(envPath, content, { mode: 0o600 });
  console.log('.env preparado con credenciales locales; valores existentes conservados.');
} else {
  console.log('.env ya está preparado; no se modificó.');
}
