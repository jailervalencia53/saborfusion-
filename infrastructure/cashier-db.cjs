// Herramienta explícita de desarrollo. No elimina ni reinicializa bases existentes.
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Client, escapeIdentifier, escapeLiteral } = require('pg');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });

const root = path.join(__dirname, '..');
const command = process.argv[2];
const user = process.env.CASHIER_DB_USER || 'cashier_service';
const password = process.env.CASHIER_DB_PASSWORD;
const database = process.env.CASHIER_DB_NAME || 'saborfusion_cashier';
const testDatabase = process.env.CASHIER_TEST_DB_NAME || 'saborfusion_cashier_test';
const host = process.env.CASHIER_DB_HOST || '127.0.0.1';
const port = process.env.CASHIER_DB_PORT || process.env.POSTGRES_PORT || '15432';

function urlFor(name) {
  if (!password) throw new Error('Define CASHIER_DB_PASSWORD mediante init-env.cjs');
  const url = new URL('postgresql://localhost');
  url.hostname = host;
  url.port = port;
  url.username = user;
  url.password = password;
  url.pathname = '/' + name;
  return url.toString();
}

function run(script, url) {
  // Ejecutar npm por Node evita diferencias de quoting entre cmd.exe y PowerShell.
  const npmCli = process.env.npm_execpath || path.join(path.dirname(process.execPath), process.platform === 'win32' ? 'node_modules/npm/bin/npm-cli.js' : '../lib/node_modules/npm/bin/npm-cli.js');
  const result = spawnSync(process.execPath, [npmCli, 'run', script, '--workspace', '@saborfusion/cashier-service'], {
    cwd: root, stdio: 'inherit', env: { ...process.env, CASHIER_DATABASE_URL: url },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Falló ${script}`);
}

async function provision() {
  if (!password) throw new Error('Define CASHIER_DB_PASSWORD mediante init-env.cjs');
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(user) || ![database, testDatabase].every(name => /^[a-z_][a-z0-9_]{0,62}$/.test(name))) {
    throw new Error('Usar identificadores PostgreSQL simples para usuario y bases del caja');
  }
  if ([process.env.MENU_DB_USER || 'menu_service',process.env.TABLE_DB_USER || 'table_service',process.env.ORDER_DB_USER || 'order_service',process.env.KITCHEN_DB_USER || 'kitchen_service',process.env.NOTIFICATION_DB_USER || 'notification_service'].includes(user) || database === testDatabase || !testDatabase.endsWith('_test') || [database, testDatabase].some(name => [process.env.POSTGRES_DB || 'saborfusion', process.env.MENU_DB_NAME || 'saborfusion_menu', process.env.MENU_TEST_DB_NAME || 'saborfusion_menu_test',process.env.TABLE_DB_NAME || 'saborfusion_table',process.env.TABLE_TEST_DB_NAME || 'saborfusion_table_test',process.env.ORDER_DB_NAME || 'saborfusion_order',process.env.ORDER_TEST_DB_NAME || 'saborfusion_order_test',process.env.KITCHEN_DB_NAME || 'saborfusion_kitchen',process.env.NOTIFICATION_DB_NAME || 'saborfusion_notification'].includes(name))) {
    throw new Error('Las bases de caja y pruebas deben ser exclusivas y distintas; la de pruebas termina en _test');
  }
  const admin = new Client({ host, port: Number(port), user: process.env.POSTGRES_USER || 'saborfusion_dev', password: process.env.POSTGRES_PASSWORD, database: process.env.POSTGRES_DB || 'saborfusion', connectionTimeoutMillis: 5000 });
  await admin.connect();
  try {
    const roles = await admin.query('SELECT rolname, rolsuper, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname=$1', [user]);
    if (!roles.rowCount) {
      await admin.query(`CREATE ROLE ${escapeIdentifier(user)} LOGIN PASSWORD ${escapeLiteral(password)} NOSUPERUSER NOCREATEDB NOCREATEROLE`);
    } else if (roles.rows[0].rolsuper || roles.rows[0].rolcreatedb || roles.rows[0].rolcreaterole) {
      throw new Error('El usuario de caja existente tiene privilegios excesivos');
    }
    for (const name of [database, testDatabase]) {
      const found = await admin.query('SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=$1', [name]);
      if (found.rowCount && found.rows[0].owner !== user) throw new Error('Una base solicitada ya existe con otro propietario; no se modificó');
      if (!found.rowCount) {
        await admin.query(`CREATE DATABASE ${escapeIdentifier(name)} OWNER ${escapeIdentifier(user)}`);
        await admin.query(`REVOKE CONNECT, TEMPORARY ON DATABASE ${escapeIdentifier(name)} FROM PUBLIC`);
      }
      const client = new Client({ connectionString: urlFor(name), connectionTimeoutMillis: 5000 });
      await client.connect();
      try {
        await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
        const acl = await client.query("SELECT EXISTS (SELECT 1 FROM pg_database d, LATERAL aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a WHERE d.datname=current_database() AND a.grantee=0 AND a.privilege_type IN ('CONNECT', 'TEMPORARY')) AS public_access");
        if (acl.rows[0].public_access) throw new Error('Revisar permisos públicos de la base existente');
      } finally { await client.end(); }
    }
    console.log('Bases de caja y pruebas verificadas con usuario exclusivo. No se eliminaron datos.');
  } finally { await admin.end(); }
}

async function main() {
  switch (command) {
    case 'provision': return provision();
    case 'migrate': return run('db:migrate', process.env.CASHIER_DATABASE_URL || urlFor(database));

    case 'test':
      if (testDatabase === database || !testDatabase.endsWith('_test')) throw new Error('Base de pruebas insegura');
      run('db:migrate', urlFor(testDatabase));
      return run('test:integration', urlFor(testDatabase));
    default: throw new Error('Usar provision, migrate o test');
  }
}
main().catch(() => { console.error('Operación de base de caja fallida. Revisar variables, permisos y disponibilidad; no se imprimen credenciales.'); process.exitCode = 1; });
