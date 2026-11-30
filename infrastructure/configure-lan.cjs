// Application configuration only. Never changes firewall, network profiles or QR tokens.
require('reflect-metadata');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),net=require('node:net'),{createHash}=require('node:crypto');
const {ConfigService}=require('@nestjs/config'),{QrService}=require('../services/table-service/dist/qr.service');
async function main(){
 const root=path.resolve(__dirname,'..'),args=process.argv.slice(2);if(args.length!==2||args[0]!=='--host'||net.isIP(args[1])!==4)throw Error('Uso: npm.cmd run lan:configure -- --host IP_LOCAL_DE_LA_PC');
 const host=args[1],addresses=Object.values(os.networkInterfaces()).flat().filter(Boolean);if(!addresses.some(a=>a.family==='IPv4'&&!a.internal&&a.address===host))throw Error('La dirección indicada no pertenece a esta PC.');
 const base='http://'+host+':5173/',origin=new URL(base).origin,envPath=path.join(root,'.env'),content=await fs.readFile(envPath,'utf8'),env=require('dotenv').parse(content),file=path.join(root,'qr-exports/index.json'),index=JSON.parse(await fs.readFile(file,'utf8'));
 if(index.tables.length!==10)throw Error('Se esperaban las diez exportaciones oficiales.');
 const owner='http://127.0.0.1:'+(env.TABLE_PORT||3002);
 async function api(route,method='GET',body){const response=await fetch(owner+route,{method,headers:{Authorization:'Bearer '+env.TABLE_ADMIN_API_KEY,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('Table Service HTTP '+response.status);return response.json();}
 const {data:tables}=await api('/admin/tables'),prepared=[];
 for(const entry of index.tables){const table=tables.find(t=>t.number===entry.number);if(!table?.active||!table.qrEnabled)throw Error('Mesa '+entry.number+' no tiene QR vigente; no se emitirá otro automáticamente.');
  const old=new URL(entry.url),token=new URLSearchParams(old.hash.slice(1)).get('qr');if(!/^[a-f0-9]{64}$/.test(token??''))throw Error('Exportación inválida.');
  const response=await fetch(owner+'/public/qr/resolve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})});if(!response.ok||(await response.json()).table.number!==entry.number)throw Error('El QR exportado no corresponde a mesa '+entry.number);
  const url=new URL(base);url.hash=old.hash;const files=entry.url===url.toString()?null:await new QrService(new ConfigService({TABLE_PUBLIC_MENU_URL:base})).render(entry.number,token);prepared.push({entry,table,url:url.toString(),files,fingerprint:createHash('sha256').update(token).digest('hex')});
 }
 const backup=path.join(root,'backups','configuracion-lan-'+Date.now());await fs.mkdir(backup,{recursive:true});await fs.writeFile(path.join(backup,'.env'),content,{mode:0o600,flag:'wx'});await fs.copyFile(file,path.join(backup,'index.json'));
 let next=content;const values={TABLE_PUBLIC_MENU_URL:base};for(const key of ['CORS_ORIGINS','ADMIN_ALLOWED_ORIGINS','CUSTOMER_ALLOWED_ORIGINS','STAFF_ALLOWED_ORIGINS','KITCHEN_ALLOWED_ORIGINS','CASHIER_ALLOWED_ORIGINS'])values[key]=[...new Set((env[key]??'http://localhost:5173,http://127.0.0.1:5173').split(',').map(v=>v.trim()).filter(Boolean).concat(origin))].join(',');
 for(const [key,value] of Object.entries(values)){const pattern=new RegExp('^'+key+'=.*$','m');next=pattern.test(next)?next.replace(pattern,key+'='+value):next.trimEnd()+'\n'+key+'='+value+'\n';}await fs.writeFile(envPath,next,{mode:0o600});
 let changed=0;
 for(const item of prepared){const {entry,table,url,files}=item;await api('/admin/tables/'+table.id+'/qr/archive','POST',{url});if(files){const stem='mesa-'+String(entry.number).padStart(2,'0');for(const ext of ['png','pdf']){const dest=path.join(root,'qr-exports',stem+'.'+ext);await fs.copyFile(dest,path.join(backup,stem+'.'+ext));await fs.writeFile(dest,Buffer.from(ext==='png'?files.pngBase64:files.pdfBase64,'base64'));}entry.url=url;changed++;}const actual=await api('/admin/tables/'+table.id+'/qr?format=files');if(actual.url!==url)throw Error('No coincide el QR oficial de mesa '+entry.number);}
 await fs.writeFile(file,JSON.stringify(index,null,2),{mode:0o600});console.log('Base LAN: '+base+'; exportaciones corregidas: '+changed+'. Verificados los diez QR oficiales. Tokens y visitas conservados. No se modificó Windows.');
}
main().catch(e=>{console.error('Configuración LAN incompleta: '+e.message.replace(/[a-f0-9]{64}/gi,'[token]'));process.exitCode=1;});
