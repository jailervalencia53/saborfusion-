require('reflect-metadata');
const path=require('node:path'),{spawn}=require('node:child_process'),{randomBytes,randomUUID}=require('node:crypto');
const {NestFactory}=require('@nestjs/core');
const {hashPassword}=require('../packages/admin-security/password.cjs');
require('dotenv').config({path:path.resolve(__dirname,'../.env'),quiet:true});
async function main(){
 // Cuenta de prueba SOLO en este Gateway temporal de loopback; no modifica .env ni la cuenta del propietario.
 const accounts=process.argv.includes('--accounts'),feedback=process.argv.includes('--feedback');
 const password=randomBytes(24).toString('hex');Object.assign(process.env,{NODE_ENV:'test',PERSONAL_DB_PASSWORD:'',ADMIN_USERNAME:'billing-verification',ADMIN_PASSWORD_HASH:await hashPassword(password),ADMIN_ALLOWED_ORIGINS:'http://127.0.0.1:5173',ADMIN_COOKIE_SECURE:'false',ADMIN_REDIS_PREFIX:'sf:admin:billing-e2e:'+randomUUID()+':',REDIS_HOST:'127.0.0.1',ORDER_SERVICE_URL:'http://127.0.0.1:'+(process.env.ORDER_PORT||3003),MENU_SERVICE_URL:'http://127.0.0.1:'+(process.env.MENU_PORT||3001),TABLE_SERVICE_URL:'http://127.0.0.1:'+(process.env.TABLE_PORT||3002),NOTIFICATION_SERVICE_URL:'http://127.0.0.1:'+(process.env.NOTIFICATION_PORT||3005)});
 const {AppModule}=require('../apps/api-gateway/dist/app.module.js'),{configureApp}=require('../apps/api-gateway/dist/configure-app.js');
 const app=await NestFactory.create(AppModule,{logger:false});configureApp(app);await app.listen(0,'127.0.0.1');
 try{const target=await app.getUrl();const code=await new Promise((resolve,reject)=>{if(!process.env.npm_execpath)throw Error('Ejecuta npm run test:billing:browser.');const child=spawn(process.execPath,[process.env.npm_execpath,'run','test:web:browser','--',...(accounts||feedback?[]:['--project=mobile']),'--workers=1',feedback?'e2e/feedback.spec.ts':accounts?'e2e/accounts.spec.ts':'e2e/billing.spec.ts'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,E2E_BILLING_ADMIN_TARGET:target,E2E_BILLING_ADMIN_PASSWORD:password,E2E_BILLING_LIVE:accounts||feedback?'false':'true',E2E_ACCOUNTS_LIVE:accounts?'true':'false',E2E_FEEDBACK_LIVE:feedback?'true':'false'},stdio:'inherit'});child.once('error',reject);child.once('exit',resolve);});process.exitCode=code||0;}finally{await app.close();}
}
main().catch(()=>{console.error('No se pudo completar el E2E de documentos. No se imprimen credenciales.');process.exitCode=1;});
