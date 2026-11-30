const {Client,escapeIdentifier,escapeLiteral}=require('pg');const path=require('node:path');
require('dotenv').config({path:path.join(__dirname,'../.env'),quiet:true});
async function main(){
 const user=process.env.PERSONAL_DB_USER||'personal_service',password=process.env.PERSONAL_DB_PASSWORD;
 const names=[process.env.PERSONAL_DB_NAME||'saborfusion_personal',process.env.PERSONAL_TEST_DB_NAME||'saborfusion_personal_test'];
 if(!password||names[0]===names[1]||!names[1].endsWith('_test')||!user.startsWith('personal_')||![user,...names].every(v=>/^[a-z][a-z0-9_]{0,62}$/.test(v))||names.some(v=>!v.startsWith('saborfusion_personal')))throw Error('Configuración exclusiva de personal inválida.');
 const db=new Client({host:process.env.PERSONAL_DB_HOST||'127.0.0.1',port:Number(process.env.PERSONAL_DB_PORT||process.env.POSTGRES_PORT||15432),user:process.env.POSTGRES_USER,password:process.env.POSTGRES_PASSWORD,database:process.env.POSTGRES_DB});await db.connect();
 try{
  const role=(await db.query('SELECT rolsuper,rolcreatedb,rolcreaterole,rolbypassrls FROM pg_roles WHERE rolname=$1',[user])).rows[0];
  if(!role)await db.query(`CREATE ROLE ${escapeIdentifier(user)} LOGIN PASSWORD ${escapeLiteral(password)} NOSUPERUSER NOCREATEDB NOCREATEROLE`);else if(Object.values(role).some(Boolean))throw Error('Privilegios del rol inválidos.');
  for(const name of names){const existing=(await db.query('SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=$1',[name])).rows[0];if(existing&&existing.owner!==user)throw Error('La base existente tiene otro propietario.');if(!existing){await db.query(`CREATE DATABASE ${escapeIdentifier(name)} OWNER ${escapeIdentifier(user)}`);await db.query(`REVOKE ALL ON DATABASE ${escapeIdentifier(name)} FROM PUBLIC`);}}
  console.log('Bases exclusivas de personal preparadas; no se sobrescribieron datos ni credenciales.');
 }finally{await db.end();}
}
main().catch(()=>{console.error('No se pudo provisionar el directorio de personal.');process.exitCode=1;});
