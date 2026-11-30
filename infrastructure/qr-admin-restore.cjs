// Maintenance explicitly authorized: preserve active QR; replace revoked 01 and 09 only.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
async function main(){
 const root=path.resolve(__dirname,'..'),env=require('dotenv').parse(await fs.readFile(path.join(root,'.env'))),dir=path.join(root,'qr-exports'),file=path.join(dir,'index.json');
 const index=JSON.parse(await fs.readFile(file,'utf8'));
 const base='http://127.0.0.1:'+(env.TABLE_PORT||3002);
 async function request(route,method='GET',body){const res=await fetch(base+route,{method,headers:{Authorization:'Bearer '+env.TABLE_ADMIN_API_KEY,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});if(!res.ok)throw Error('Table HTTP '+res.status+' en '+route.replace(/[a-f0-9-]{36}/g,'mesa'));return res.json();}
 const {data:tables}=await request('/admin/tables');
 const backup=path.join(root,'backups','qr-admin-'+Date.now());await fs.mkdir(backup,{recursive:true});await fs.copyFile(file,path.join(backup,'index.json'));
 for(const name of ['mesa-01.png','mesa-01.pdf','mesa-09.png','mesa-09.pdf'])await fs.copyFile(path.join(dir,name),path.join(backup,name));
 const preserved=new Map();
 for(const t of tables){const entry=index.tables.find(e=>Number(e.number)===t.number);if(!entry)throw Error('Falta exportación mesa '+t.number);
  if(t.qrEnabled&&![1,9].includes(t.number)){preserved.set(t.number,crypto.createHash('sha256').update(entry.url).digest('hex'));await request('/admin/tables/'+t.id+'/qr/archive','POST',{url:entry.url});}
  else if([1,9].includes(t.number)){let valid=false;if(t.qrEnabled){try{await request('/admin/tables/'+t.id+'/qr/archive','POST',{url:entry.url});valid=true;}catch(e){if(!e.message.startsWith('Table HTTP 409'))throw e;}}if(valid){console.log('QR actual conservado: mesa '+t.number);continue;}const qr=await request('/admin/tables/'+t.id+'/qr','POST',{});entry.url=qr.url;const stem='mesa-'+String(t.number).padStart(2,'0');await fs.writeFile(path.join(dir,stem+'.png'),Buffer.from(qr.pngBase64,'base64'));await fs.writeFile(path.join(dir,stem+'.pdf'),Buffer.from(qr.pdfBase64,'base64'));await fs.writeFile(file,JSON.stringify(index,null,2));console.log('QR nuevo emitido: mesa '+t.number);}
  else throw Error('QR inesperadamente inactivo: mesa '+t.number);
 }
 for(const t of tables){const qr=await request('/admin/tables/'+t.id+'/qr');if(!qr.pngBase64)throw Error('Vista QR ausente');const entry=index.tables.find(e=>Number(e.number)===t.number);if(preserved.has(t.number)&&preserved.get(t.number)!==crypto.createHash('sha256').update(entry.url).digest('hex'))throw Error('Cambió QR activo');const token=new URLSearchParams(new URL(entry.url).hash.slice(1)).get('qr');if(!token)throw Error('Formato de URL QR no reconocido');const res=await fetch(base+'/public/qr/resolve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})});if(!res.ok)throw Error('QR no resuelve: '+t.number+' HTTP '+res.status);}
 console.log('Verificados 10 QR oficiales; conservados todos los enlaces que estaban activos. Copia protegida en backups.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
