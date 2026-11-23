require('reflect-metadata');
const fs=require('node:fs');
const path=require('node:path');
const {ConfigService}=require('@nestjs/config');
const {QrService}=require('../services/table-service/dist/qr.service.js');
const directory=path.resolve(__dirname,'../qr-exports');
async function main(){
  const index=JSON.parse(fs.readFileSync(path.join(directory,'index.json'),'utf8'));
  for(const entry of index.tables){
    if(!Number.isInteger(entry.number)||entry.number<1||entry.number>999) throw new Error('Mesa inválida');
    const url=new URL(entry.url);const token=new URLSearchParams(url.hash.slice(1)).get('qr');
    if(!token||!/^[0-9a-f]{64}$/.test(token))throw new Error('QR inválido');
    url.hash='';
    const files=await new QrService(new ConfigService({TABLE_PUBLIC_MENU_URL:url.toString()})).render(entry.number,token);
    const label=String(entry.number).padStart(2,'0');
    fs.writeFileSync(path.join(directory,'mesa-'+label+'.png'),Buffer.from(files.pngBase64,'base64'));
    fs.writeFileSync(path.join(directory,'mesa-'+label+'.pdf'),Buffer.from(files.pdfBase64,'base64'));
  }
  console.log('QR reimpresos con marca y número de mesa. Tokens y sesiones sin cambios.');
}
main().catch(()=>{console.error('No se pudo reimprimir; verificar compilación e índice exportado.');process.exitCode=1;});
