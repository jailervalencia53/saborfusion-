// Exportación explícita de desarrollo: nunca imprime ni guarda la clave admin.
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({path:path.join(__dirname,'../.env'),quiet:true});
const directory = path.resolve(__dirname,'../qr-exports');
const base = process.env.TABLE_GATEWAY_URL || `http://127.0.0.1:${process.env.PORT || 3000}/api`;
async function api(endpoint, method='GET', body) {
  if(!process.env.TABLE_ADMIN_API_KEY) throw new Error('Clave administrativa ausente');
  const response = await fetch(base+endpoint,{method,signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+process.env.TABLE_ADMIN_API_KEY,...(body ? {'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  if(!response.ok) throw new Error('Operación administrativa rechazada: HTTP '+response.status);
  return response.json();
}
async function main() {
  const result = await api('/admin/tables');
  if(!Array.isArray(result.data)) throw new Error('Respuesta inválida');
  fs.mkdirSync(directory,{recursive:true});
  const indexPath=path.join(directory,'index.json');
  const previous=fs.existsSync(indexPath)?JSON.parse(fs.readFileSync(indexPath,'utf8')):{tables:[]};
  const index=Array.isArray(previous.tables)?previous.tables:[];
  let created=0;
  for(const table of result.data.filter(table=>Number.isInteger(table.number)&&table.number>=1&&table.number<=10)) {
    if(table.qrEnabled) continue; // No reemplazar un QR existente sin acción explícita.
    const files=await api('/admin/tables/'+encodeURIComponent(table.id)+'/qr','POST');
    const label=String(table.number).padStart(2,'0');
    const png='mesa-'+label+'.png', pdf='mesa-'+label+'.pdf';
    fs.writeFileSync(path.join(directory,png),Buffer.from(files.pngBase64,'base64'));
    fs.writeFileSync(path.join(directory,pdf),Buffer.from(files.pdfBase64,'base64'));
    const entry={number:table.number,capacity:table.capacity,url:files.url,png,pdf};
    const old=index.findIndex(row=>row.number===table.number);
    if(old>=0) index[old]=entry; else index.push(entry);
    // Persistir cada resultado antes del siguiente: no perder enlaces ya emitidos.
    fs.writeFileSync(indexPath,JSON.stringify({tables:index},null,2),{mode:0o600});
    created++;
  }
  console.log(`QR nuevos exportados: ${created}. Los QR existentes no se reemplazaron. Archivos en qr-exports/.`);
}
main().catch(error=>{console.error(error instanceof Error?error.message:'No se pudieron exportar los QR');process.exitCode=1;});
