require('reflect-metadata');
const fs=require('node:fs');
const path=require('node:path');
const {ConfigService}=require('@nestjs/config');
const {QrService}=require('../services/table-service/dist/qr.service.js');
const directory=path.resolve(__dirname,'../qr-exports');
async function main(){
  const args=process.argv.slice(2);
  if(args.length&&!(args.length===2&&args[0]==='--base-url'))throw new Error('Uso: node infrastructure/reprint-table-qrs.cjs [--base-url http://IP:5173/]');
  const base=args.length?new URL(args[1]):null;
  if(base&&(!['http:','https:'].includes(base.protocol)||base.username||base.password||base.hash||base.search))throw new Error('URL base inválida');
  const index=JSON.parse(fs.readFileSync(path.join(directory,'index.json'),'utf8'));
  for(const entry of index.tables){
    if(!Number.isInteger(entry.number)||entry.number<1||entry.number>999) throw new Error('Mesa inválida');
    const original=new URL(entry.url);const token=new URLSearchParams(original.hash.slice(1)).get('qr');
    if(!token||!/^[0-9a-f]{64}$/.test(token))throw new Error('QR inválido');
    const url=base?new URL(base):original;url.hash='';
    const files=await new QrService(new ConfigService({TABLE_PUBLIC_MENU_URL:url.toString()})).render(entry.number,token);
    const label=String(entry.number).padStart(2,'0');
    fs.writeFileSync(path.join(directory,'mesa-'+label+'.png'),Buffer.from(files.pngBase64,'base64'));
    fs.writeFileSync(path.join(directory,'mesa-'+label+'.pdf'),Buffer.from(files.pdfBase64,'base64'));
    entry.url=files.url;
  }
  fs.writeFileSync(path.join(directory,'index.json'),JSON.stringify(index,null,2),{mode:0o600});
  console.log('QR reimpresos con marca y número de mesa. Tokens y sesiones sin cambios.');
}
main().catch(error=>{console.error('No se pudo reimprimir: '+(error instanceof Error?error.message.replace(/[a-f0-9]{64}/gi,'[token]'):'verificar compilación e índice exportado'));process.exitCode=1;});
