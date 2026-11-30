// Explicit local demonstration cleanup. Never changes payments, orders or numbering.
const fs=require('node:fs'),path=require('node:path'),{Client}=require('pg');
require('dotenv').config({path:path.join(__dirname,'../.env'),quiet:true});
async function main(){
 const db=new Client({host:process.env.ORDER_DB_HOST||'127.0.0.1',port:Number(process.env.ORDER_DB_PORT||process.env.POSTGRES_PORT||15432),user:process.env.ORDER_DB_USER,password:process.env.ORDER_DB_PASSWORD,database:process.env.ORDER_DB_NAME});
 await db.connect();
 try{
  await db.query('BEGIN');await db.query('LOCK TABLE "DemoDocument" IN SHARE ROW EXCLUSIVE MODE');
  const rows=(await db.query('SELECT * FROM "DemoDocument" WHERE kind=\'BOLETA\' ORDER BY "issuedAt" DESC,id DESC FOR UPDATE')).rows;
  if(rows.some(row=>row.snapshot?.isDemo!==true))throw Error('Solo se permite limpiar documentos de demostración.');
  const keep=rows.find(row=>row.status==='ISSUED')??rows[0],removed=rows.filter(row=>row.id!==keep?.id),ids=removed.map(row=>row.id);
  if(!ids.length){await db.query('COMMIT');console.log('No hay boletas sobrantes.');return;}
  const backup={database:process.env.ORDER_DB_NAME,createdAt:new Date().toISOString(),kept:keep.id,documents:removed,links:{}};
  for(const table of ['DocumentPayment','SharedDocumentPayment','DocumentOrder','DocumentAudit'])backup.links[table]=(await db.query(`SELECT * FROM "${table}" WHERE "documentId"=ANY($1::uuid[])`,[ids])).rows;
  console.log(`Boletas: ${rows.length}; conservar: ${keep.series}-${keep.number}; retirar: ${removed.length}. Facturas, precuentas, pagos y pedidos se conservan.`);
  if(!process.argv.includes('--apply')){await db.query('ROLLBACK');console.log('Vista previa. La eliminación requiere --apply.');return;}
  const directory=path.resolve(__dirname,'../backups');fs.mkdirSync(directory,{recursive:true});
  const file=path.join(directory,'boletas-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json');fs.writeFileSync(file,JSON.stringify(backup,null,2),{flag:'wx',mode:0o600});
  for(const table of ['DocumentPayment','SharedDocumentPayment','DocumentOrder','DocumentAudit'])await db.query(`DELETE FROM "${table}" WHERE "documentId"=ANY($1::uuid[])`,[ids]);
  await db.query('DELETE FROM "DemoDocument" WHERE id=ANY($1::uuid[])',[ids]);
  if((await db.query('SELECT count(*)::int AS n FROM "DemoDocument" WHERE kind=\'BOLETA\'')).rows[0].n!==1)throw Error('No se pudo verificar la boleta conservada.');
  await db.query('COMMIT');console.log('Limpieza completada. Respaldo protegido: '+file);
 }catch(error){await db.query('ROLLBACK').catch(()=>{});throw error;}finally{await db.end();}
}
main().catch(error=>{console.error(error.message==='Solo se permite limpiar documentos de demostración.'?error.message:'No se pudo completar la limpieza; se revirtió la transacción.');process.exitCode=1;});
