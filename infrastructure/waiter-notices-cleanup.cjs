// Authorized cleanup: keep one visible kitchen notice, preserve its inbox tombstones.
const fs=require('node:fs/promises'),path=require('node:path'),{Client}=require('pg');
async function main(){
 const root=path.resolve(__dirname,'..'),env=require('dotenv').parse(await fs.readFile(path.join(root,'.env')));
 const config=prefix=>({host:'127.0.0.1',port:Number(env.POSTGRES_PORT||15432),user:env[prefix+'_DB_USER'],password:env[prefix+'_DB_PASSWORD'],database:env[prefix+'_DB_NAME']});
 const db=new Client(config('NOTIFICATION')),orders=new Client(config('ORDER'));await db.connect();await orders.connect();
 try{await db.query('BEGIN');await db.query('LOCK TABLE staff_notification IN SHARE ROW EXCLUSIVE MODE');
  const rows=(await db.query('SELECT * FROM staff_notification WHERE archived_at IS NULL ORDER BY position DESC')).rows;
  if(rows.length<=1){await db.query('COMMIT');console.log('Avisos visibles: '+rows.length+'. No fue necesario retirar otros.');return;}
  const ids=rows.map(row=>row.payload.orderId),ready=new Set((await orders.query('SELECT id FROM "Order" WHERE id=ANY($1::uuid[]) AND status=\'READY\'',[ids])).rows.map(r=>r.id));
  const keep=rows.find(row=>ready.has(row.payload.orderId))??rows[0];
  const folder=path.join(root,'backups');await fs.mkdir(folder,{recursive:true});await fs.writeFile(path.join(folder,'avisos-cocina-'+Date.now()+'.json'),JSON.stringify({keep:keep.event_id,notifications:rows},null,2),{flag:'wx',mode:0o600});
  const result=await db.query('UPDATE staff_notification SET archived_at=now() WHERE archived_at IS NULL AND event_id<>$1',[keep.event_id]);await db.query('COMMIT');
  console.log('Se dejó un aviso de cocina visible; archivados '+result.rowCount+' con respaldo. Pedidos e idempotencia conservados.');
 }catch(e){await db.query('ROLLBACK');throw e;}finally{await db.end();await orders.end();}
}
main().catch(()=>{console.error('No se pudo completar la limpieza de avisos. No se borraron pedidos.');process.exitCode=1;});
