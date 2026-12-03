'use strict';
const {createCipheriv,createDecipheriv,createHash,randomBytes}=require('node:crypto');
const {Client}=require('pg');

function publicBase(value) {
  const url=new URL(value);
  if(url.protocol!=='https:'||!url.hostname.endsWith('.chilecentral.cloudapp.azure.com')||url.username||url.password||url.port||url.hash||url.search||url.pathname!=='/')throw Error('URL pública de Azure inválida.');
  return url;
}
function keyBytes(value) {
  if(!/^[a-f0-9]{64}$/i.test(value||''))throw Error('Clave de archivo QR inválida.');
  return Buffer.from(value,'hex');
}
function seal(value,key) {
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  const encrypted=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString('base64');
}
function unseal(value,key) {
  const bytes=Buffer.from(value,'base64');
  if(bytes.length<29)throw Error('Archivo QR incompleto.');
  const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
  cipher.setAuthTag(bytes.subarray(12,28));
  return Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString('utf8');
}
function rebase(row,base,key) {
  if(!row.qrTokenHash||!row.qrArchive)return {changed:false,reason:'sin archivo vigente'};
  const original=new URL(unseal(row.qrArchive,key));
  const token=new URLSearchParams(original.hash.slice(1)).get('qr');
  if(!token||!/^[a-f0-9]{64}$/.test(token)||createHash('sha256').update(token).digest('hex')!==row.qrTokenHash)throw Error('El archivo no coincide con el token vigente de la mesa '+row.number);
  const next=new URL(base);
  // Preserve the complete fragment and token; change only the public base URL.
  next.hash=original.hash;
  if(next.toString()===original.toString())return {changed:false,reason:'ya configurado'};
  return {changed:true,reason:'dominio actualizado',archive:seal(next.toString(),key)};
}
function preserved(rows) {
  return JSON.stringify(rows.map(({qrArchive,...rest})=>rest));
}
async function main() {
  const apply=process.argv.includes('--apply');
  const base=publicBase(process.env.TABLE_PUBLIC_MENU_URL).toString();
  const key=keyBytes(process.env.TABLE_QR_STORAGE_KEY);
  const db=new Client({host:process.env.TABLE_DB_HOST,port:Number(process.env.TABLE_DB_PORT||5432),
    user:process.env.TABLE_DB_USER,password:process.env.TABLE_DB_PASSWORD,database:process.env.TABLE_DB_NAME,connectionTimeoutMillis:5000});
  await db.connect();
  try {
    await db.query(apply?'BEGIN':'BEGIN READ ONLY');
    await db.query("SET LOCAL lock_timeout='5s'");
    await db.query("SET LOCAL statement_timeout='15s'");
    const selection='SELECT id,number,capacity,status,active,"qrActive","qrTokenHash","qrArchive","createdAt","updatedAt" FROM "Table" ORDER BY number';
    const {rows}=await db.query(selection+(apply?' FOR UPDATE':''));
    const before=preserved(rows);
    let changes=0;
    for(const row of rows){
      const result=rebase(row,base,key);
      if(result.changed){
        changes++;
        if(apply){const update=await db.query('UPDATE "Table" SET "qrArchive"=$1 WHERE id=$2 AND "qrArchive"=$3 AND "qrTokenHash"=$4',[result.archive,row.id,row.qrArchive,row.qrTokenHash]);if(update.rowCount!==1)throw Error('La mesa cambió durante la actualización.');}
      }
    }
    if(apply&&preserved((await db.query(selection)).rows)!==before)throw Error('Cambió un dato protegido de las mesas.');
    await db.query('COMMIT');
    console.log(JSON.stringify({mode:apply?'aplicado':'solo consulta',tables:rows.length,changedArchives:changes,
      preserved:'tokens, hashes, activación, estados, capacidades y fechas',
      qrStatus:rows.map(row=>({table:row.number,state:!row.qrTokenHash?'revocado':row.qrActive?'activo':'apagado'}))},null,2));
  }catch(error){await db.query('ROLLBACK').catch(()=>{});throw error;}finally{await db.end();}
}
if(require.main===module)main().catch(()=>{console.error('No se pudo actualizar el dominio QR. Transacción revertida; no se muestran secretos.');process.exitCode=1;});
module.exports={publicBase,keyBytes,seal,unseal,rebase,preserved};
