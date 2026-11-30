const fs=require('node:fs');
const path=require('node:path');
const {Client}=require('pg');
require('dotenv').config({path:path.join(__dirname,'../.env'),quiet:true});
async function main(){
 const client=new Client({connectionString:process.env.CASHIER_DATABASE_URL});
 await client.connect();
 try{
  await client.query('BEGIN');await client.query("SELECT pg_advisory_xact_lock(hashtext('cashier:migrations'))");
  await client.query('CREATE TABLE IF NOT EXISTS cashier_migration(id text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())');
  const files=fs.readdirSync(path.join(__dirname,'../services/cashier-service/migrations')).filter(f=>f.endsWith('.sql')).sort();
  for(const file of files){if((await client.query('SELECT 1 FROM cashier_migration WHERE id=$1',[file])).rowCount)continue;await client.query(fs.readFileSync(path.join(__dirname,'../services/cashier-service/migrations',file),'utf8'));await client.query('INSERT INTO cashier_migration(id) VALUES($1)',[file]);}
  await client.query('COMMIT');console.log('Migraciones de caja aplicadas; sin reinicializar datos.');
 }catch(error){await client.query('ROLLBACK');throw error;}finally{await client.end();}
}
main().catch(()=>{console.error('No se pudo migrar la base exclusiva de caja.');process.exitCode=1;});
