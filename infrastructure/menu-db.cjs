// Herramienta explícita de desarrollo. No elimina ni reinicializa bases existentes.
const path = require('node:path');
const { readdir } = require('node:fs/promises');
const { spawnSync } = require('node:child_process');
const { Client, escapeIdentifier, escapeLiteral } = require('pg');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });

const root = path.join(__dirname, '..');
const command = process.argv[2];
const user = process.env.MENU_DB_USER || 'menu_service';
const password = process.env.MENU_DB_PASSWORD;
const database = process.env.MENU_DB_NAME || 'saborfusion_menu';
const testDatabase = process.env.MENU_TEST_DB_NAME || 'saborfusion_menu_test';
const host = process.env.MENU_DB_HOST || '127.0.0.1';
const port = process.env.MENU_DB_PORT || process.env.POSTGRES_PORT || '15432';

function urlFor(name) {
  if (!password) throw new Error('Define MENU_DB_PASSWORD mediante init-env.cjs');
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
  const result = spawnSync(process.execPath, [npmCli, 'run', script, '--workspace', '@saborfusion/menu-service'], {
    cwd: root, stdio: 'inherit', env: { ...process.env, MENU_DATABASE_URL: url },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Falló ${script}`);
}

async function provision() {
  if (!password) throw new Error('Define MENU_DB_PASSWORD mediante init-env.cjs');
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(user) || ![database, testDatabase].every(name => /^[a-z_][a-z0-9_]{0,62}$/.test(name))) {
    throw new Error('Usar identificadores PostgreSQL simples para usuario y bases del menú');
  }
  if (database === testDatabase || !testDatabase.endsWith('_test') || [database, testDatabase].includes(process.env.POSTGRES_DB || 'saborfusion')) {
    throw new Error('Las bases de menú y pruebas deben ser exclusivas y distintas; la de pruebas termina en _test');
  }
  const admin = new Client({ host, port: Number(port), user: process.env.POSTGRES_USER || 'saborfusion_dev', password: process.env.POSTGRES_PASSWORD, database: process.env.POSTGRES_DB || 'saborfusion', connectionTimeoutMillis: 5000 });
  await admin.connect();
  try {
    const roles = await admin.query('SELECT rolname, rolsuper, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname=$1', [user]);
    if (!roles.rowCount) {
      await admin.query(`CREATE ROLE ${escapeIdentifier(user)} LOGIN PASSWORD ${escapeLiteral(password)} NOSUPERUSER NOCREATEDB NOCREATEROLE`);
    } else if (roles.rows[0].rolsuper || roles.rows[0].rolcreatedb || roles.rows[0].rolcreaterole) {
      throw new Error('El usuario de menú existente tiene privilegios excesivos');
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
    console.log('Bases de menú y pruebas verificadas con usuario exclusivo. No se eliminaron datos.');
  } finally { await admin.end(); }
}

// UUID del producto y nombre exacto del archivo publicado por Vite.
const photos = [
  ['00000000-0000-4000-8000-000000000101', 'PAPA_A_LA_HUANCAINA.webp'],
  ['00000000-0000-4000-8000-000000000102', 'causa-limeña.jpg'],
  ['00000000-0000-4000-8000-000000000103', 'anticuchos.jpg'],
  ['00000000-0000-4000-8000-000000000104', 'lomo-saltado.png'],
  ['00000000-0000-4000-8000-000000000105', 'Aji-gallina.jpg'],
  ['00000000-0000-4000-8000-000000000106', 'arroz-con-pollo.jpg'],
  ['00000000-0000-4000-8000-000000000107', 'ceviche_peruano.jpg'],
  ['00000000-0000-4000-8000-000000000108', 'arroz-con-mariscos.jpg'],
  ['00000000-0000-4000-8000-000000000109', 'jalea-mixta.jpg'],
  ['00000000-0000-4000-8000-000000000110', 'suspiro-de-limena.jpg'],
  ['00000000-0000-4000-8000-000000000111', 'mazamorra-morada.jpg'],
  ['00000000-0000-4000-8000-000000000112', 'arroz-con_leche.webp'],
];

async function syncPhotos() {
  const entries = await readdir(path.join(root, 'apps/web-client/public/images/platos'), { withFileTypes: true });
  const files = new Set(entries.filter(entry => entry.isFile() && /\.(jpe?g|png|webp)$/i.test(entry.name)).map(entry => entry.name));
  const client = new Client({ connectionString: urlFor(database), connectionTimeoutMillis: 5000 });
  const results = [];
  await client.connect();
  try {
    await client.query('BEGIN');
    for (const [id, filename] of photos) {
      if (!files.has(filename)) {
        results.push(filename + ": sin archivo");
        continue;
      }
      const imageUrl = '/images/platos/' + encodeURIComponent(filename);
      const product = await client.query('SELECT "imageUrl" FROM "Product" WHERE id = $1 FOR UPDATE', [id]);
      if (!product.rowCount) throw new Error("Producto ausente: " + id + " (" + filename + ")");
      if (product.rows[0].imageUrl === imageUrl) {
        results.push(filename + ": ya vinculada");
        continue;
      }
      await client.query('UPDATE "Product" SET "imageUrl" = $1 WHERE id = $2', [imageUrl, id]);
      results.push(filename + ": vinculada");
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
  console.log(results.join("\n"));
}

async function main() {
  switch (command) {
    case 'photos': return syncPhotos();
    case 'provision': return provision();
    case 'migrate': return run('db:migrate', process.env.MENU_DATABASE_URL || urlFor(database));
    case 'seed': return run('db:seed', process.env.MENU_DATABASE_URL || urlFor(database));
    case 'test':
      if (testDatabase === database || !testDatabase.endsWith('_test')) throw new Error('Base de pruebas insegura');
      run('db:migrate', urlFor(testDatabase));
      return run('test:integration', urlFor(testDatabase));
    default: throw new Error('Usar provision, migrate, seed, photos o test');
  }
}
main().catch(() => { console.error('Operación de base de menú fallida. Revisar variables, permisos y disponibilidad; no se imprimen credenciales.'); process.exitCode = 1; });
