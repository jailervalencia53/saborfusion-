const {Client, escapeIdentifier, escapeLiteral} = require('pg');

async function main() {
  const {NOTIFICATION_DB_NAME: database, NOTIFICATION_DB_USER: user, NOTIFICATION_DB_PASSWORD: password} = process.env;
  if (!database?.startsWith('saborfusion_notification') || !/^[a-z][a-z0-9_]{0,62}$/.test(database)
      || !user?.startsWith('notification_') || !/^[a-z][a-z0-9_]{0,62}$/.test(user) || !password || password.length < 32) {
    throw Error('Configuración de base de notificaciones inválida');
  }
  const config = {host:process.env.NOTIFICATION_DB_HOST, port:Number(process.env.NOTIFICATION_DB_PORT || 5432), connectionTimeoutMillis:5000};
  const admin = new Client({...config, user:process.env.POSTGRES_USER, password:process.env.POSTGRES_PASSWORD, database:process.env.POSTGRES_DB});
  await admin.connect();
  try {
    const role = (await admin.query('SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls FROM pg_roles WHERE rolname=$1', [user])).rows[0];
    if (!role) await admin.query('CREATE ROLE ' + escapeIdentifier(user) + ' LOGIN PASSWORD ' + escapeLiteral(password) + ' NOSUPERUSER NOCREATEDB NOCREATEROLE');
    else if (Object.values(role).some(Boolean)) throw Error('Rol con privilegios excesivos');
    const existing = (await admin.query('SELECT pg_get_userbyid(datdba) owner FROM pg_database WHERE datname=$1',[database])).rows[0];
    if (existing && existing.owner !== user) throw Error('Base de notificaciones con otro propietario');
    if (!existing) {
      await admin.query('CREATE DATABASE ' + escapeIdentifier(database) + ' OWNER ' + escapeIdentifier(user));
      await admin.query('REVOKE ALL ON DATABASE ' + escapeIdentifier(database) + ' FROM PUBLIC');
    }
  } finally { await admin.end(); }
}
main().catch(() => { console.error('No se pudo preparar la base exclusiva de notificaciones'); process.exitCode=1; });
