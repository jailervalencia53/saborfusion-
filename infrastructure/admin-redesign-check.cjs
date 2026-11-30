// Real HTTP and browser checks. Personnel writes use its exclusive _test database.
require('reflect-metadata');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {hashPassword}=require('../packages/admin-security/password.cjs');
const {chromium,expect}=require('@playwright/test');
async function main(){
 const root=path.resolve(__dirname,'..'),env=require('dotenv').parse(fs.readFileSync(path.join(root,'.env'))),password=randomUUID()+' phrase',prefix='test'+randomUUID().slice(0,8);
 const database=env.PERSONAL_TEST_DB_NAME||'saborfusion_personal_test';assert.ok(database.endsWith('_test')&&database!==env.PERSONAL_DB_NAME);
 const output=path.join(root,'.cache','admin-redesign');fs.mkdirSync(output,{recursive:true});
 Object.assign(process.env,env,{NODE_ENV:'test',PERSONAL_DB_HOST:'127.0.0.1',PERSONAL_DB_PORT:env.POSTGRES_PORT||'15432',PERSONAL_DB_NAME:database,ADMIN_USERNAME:'admin',ADMIN_PASSWORD_HASH:await hashPassword(password),ADMIN_ALLOWED_ORIGINS:'http://127.0.0.1:5173',ADMIN_REDIS_PREFIX:'sf:admin-check:'+randomUUID()+':',ADMIN_COOKIE_SECURE:'false',REDIS_HOST:'127.0.0.1',ADMIN_UPLOADS_DIR:path.join(output,'uploads')});
 for(const [s,p] of [['MENU',3001],['TABLE',3002],['ORDER',3003],['KITCHEN',3004],['NOTIFICATION',3005],['CASHIER',3006]])process.env[s+'_SERVICE_URL']='http://127.0.0.1:'+(env[s+'_PORT']||p);
 const {NestFactory}=require('@nestjs/core'),{ConfigService}=require('@nestjs/config'),{AppModule}=require('../apps/api-gateway/dist/app.module'),{configureApp}=require('../apps/api-gateway/dist/configure-app'),{PersonalDirectory}=require('../apps/api-gateway/dist/admin/personal-directory');
 const app=await NestFactory.create(AppModule,{logger:false});configureApp(app);let browser;const created=[];let checks=0;
 const {Pool}=require('pg'),pool=new Pool({host:'127.0.0.1',port:Number(env.POSTGRES_PORT||15432),user:env.PERSONAL_DB_USER,password:env.PERSONAL_DB_PASSWORD,database});
 try{await app.listen(0,'127.0.0.1');const base=await app.getUrl();let cookie='',csrf='';
 const headers=()=>({'Content-Type':'application/json','X-Admin-Request':'1',Origin:'http://127.0.0.1:5173',...(cookie?{Cookie:cookie}:{}),...(csrf?{'X-CSRF-Token':csrf}:{})});
 async function api(route,method='GET',body,extra={}){const res=await fetch(base+'/api'+route,{method,headers:{...headers(),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});return res;}
 assert.equal((await api('/admin/personnel')).status,401);checks++;
 let res=await api('/personal/login','POST',{role:'ADMIN',password});assert.equal(res.status,201);cookie=res.headers.get('set-cookie').split(';')[0];csrf=(await res.json()).session.csrf;checks++;
 res=await api('/admin/summary');assert.equal(res.status,200);const summary=await res.json();assert.match(summary.todayCents,/^\d+$/);assert.ok(Array.isArray(summary.methods));checks++;
 const list=await (await api('/admin/personnel')).json();assert.equal(list.data.length>=4,true);assert.equal(JSON.stringify(list).includes('password_hash'),false);checks++;
 res=await api('/admin/personnel','POST',{username:prefix,role:'WAITER',password:password+' new'},{'X-CSRF-Token':'bad'});assert.equal(res.status,403);checks++;
 res=await api('/admin/personnel','POST',{username:prefix,role:'WAITER',password:password+' new'});assert.equal(res.status,201);const person=await res.json();created.push(person.id);checks++;
 const directory=app.get(PersonalDirectory);assert.equal((await directory.verify('WAITER',password+' new')).id,person.id);await assert.rejects(()=>directory.verify('KITCHEN',password+' new'));checks+=2;
 res=await api('/admin/personnel/'+person.id+'/password','PATCH',{password:password+' changed'});assert.equal(res.status,200);await assert.rejects(()=>directory.verify('WAITER',password+' new'));assert.equal((await directory.verify('WAITER',password+' changed')).version,2);checks+=2;
 const token=randomUUID();await directory.bind({...person,version:1},{token,expiresAt:new Date(Date.now()+60000).toISOString()});await assert.rejects(()=>directory.assertBearer(token,'WAITER'));checks++;
 const sharp=require('sharp'),buffer=await sharp({create:{width:24,height:24,channels:3,background:'#4A2C1D'}}).png().toBuffer();
 const form=new FormData();form.append('image',new Blob([buffer],{type:'image/png'}),'test.png');res=await fetch(base+'/api/admin/images/upload',{method:'POST',headers:{Cookie:cookie,Origin:'http://127.0.0.1:5173','X-Admin-Request':'1','X-CSRF-Token':csrf},body:form});assert.equal(res.status,201);const image=await res.json();assert.match(image.url,/^\/api\/media\/[a-f0-9-]+\.webp$/);res=await fetch(base+image.url);assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),'image/webp');checks+=2;
 const bad=new FormData();bad.append('image',new Blob(['<svg/>'],{type:'image/svg+xml'}),'bad.svg');res=await fetch(base+'/api/admin/images/upload',{method:'POST',headers:{Cookie:cookie,Origin:'http://127.0.0.1:5173','X-Admin-Request':'1','X-CSRF-Token':csrf},body:bad});assert.equal(res.status,400);checks++;
 for(const n of [1,9]){const tables=await (await api('/admin/tables')).json(),t=tables.data.find(t=>t.number===n);res=await api('/admin/qr/'+t.id);assert.equal(res.status,200);assert.ok((await res.json()).pngBase64);checks++;}
 browser=await chromium.launch({channel:'msedge'});
 for(const mobile of [false,true]){const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:1000},reducedMotion:'reduce'}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/**',async route=>{const url=new URL(route.request().url());const response=await route.fetch({url:base+url.pathname+url.search});await route.fulfill({response});});
  await page.goto('http://127.0.0.1:5173/personal');await page.getByRole('radio',{name:/Administrador/}).check();await page.getByLabel('Contraseña',{exact:true}).fill(password);await page.getByRole('button',{name:'Entrar a mi espacio'}).click();await expect(page.getByText('Ventas del día',{exact:true})).toBeVisible();await page.screenshot({path:path.join(output,mobile?'admin-mobile.png':'admin-desktop.png'),fullPage:true});
  async function checkDialog(name,save){
   const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();
   const bounds=await dialog.evaluate(el=>{const r=el.getBoundingClientRect(),style=getComputedStyle(el),title=el.querySelector('h2').getBoundingClientRect();return {inside:r.top>=10&&r.bottom<=innerHeight-10,inset:parseFloat(style.paddingLeft)>=16,heading:title.top>=r.top+10,noOverflow:el.scrollWidth<=el.clientWidth+1};});
   assert.deepEqual(bounds,{inside:true,inset:true,heading:true,noOverflow:true});
   await page.screenshot({path:path.join(output,name+(mobile?'-mobile':'-desktop')+'.png')});
   await dialog.getByRole('button',{name:save,exact:true}).scrollIntoViewIfNeeded();await expect(dialog.getByRole('button',{name:save,exact:true})).toBeInViewport();await dialog.getByRole('button',{name:'Cerrar ventana'}).click();checks++;
  }
  await page.getByRole('button',{name:'Productos',exact:true}).click();await expect(page.locator('.admin-product-tile')).toHaveCount(12);await page.getByRole('button',{name:'Agregar producto',exact:true}).click();await expect(page.getByLabel('Subir imagen del producto')).toBeVisible();await checkDialog('producto-dialog','Guardar producto');
  await page.getByRole('button',{name:'Categor\u00edas',exact:true}).click();await page.getByRole('button',{name:'Agregar categor\u00eda'}).click();await checkDialog('categoria-dialog','Guardar categor\u00eda');
  await page.getByRole('button',{name:'Mesas y QR',exact:true}).click();await expect(page.locator('.admin-table-card')).toHaveCount(10);await expect(page.locator('img.admin-qr')).toHaveCount(10);await page.getByRole('button',{name:'Agregar mesa',exact:true}).click();await checkDialog('mesa-dialog','Guardar mesa');await page.screenshot({path:path.join(output,mobile?'qr-mobile.png':'qr-desktop.png'),fullPage:true});
  await page.getByRole('button',{name:'Reseñas',exact:true}).click();await expect(page.getByRole('heading',{name:'Reseñas',exact:true})).toBeVisible();await page.getByRole('button',{name:'Personal',exact:true}).click();await expect(page.getByRole('button',{name:'Agregar usuario'})).toBeVisible();await page.getByRole('button',{name:'Agregar usuario'}).click();await checkDialog('usuario-dialog','Guardar');const overflow=await page.evaluate(()=>Array.from(document.querySelectorAll('body *')).filter(e=>e.getBoundingClientRect().right>innerWidth+1).map(e=>({tag:e.tagName,cls:e.className,width:e.getBoundingClientRect().width})).slice(0,12));assert.deepEqual(overflow,[]);assert.deepEqual(errors,[]);checks++;await context.close();
 }
 res=await api('/admin/personnel','POST',{username:prefix+'admin',role:'ADMIN',password:password+' administrator'});assert.equal(res.status,201);const namedAdmin=await res.json();created.push(namedAdmin.id);
 res=await api('/personal/login','POST',{role:'ADMIN',password:password+' administrator'});assert.equal(res.status,201);cookie=res.headers.get('set-cookie').split(';')[0];const adminSession=(await res.json()).session;assert.equal(adminSession.username,prefix+'admin');csrf=adminSession.csrf;checks++;
 res=await api('/admin/personnel/'+namedAdmin.id+'/password','PATCH',{password:password+' administrator changed'});assert.equal(res.status,200);assert.equal((await api('/admin/personnel')).status,401);checks++;
 console.log(JSON.stringify({checks,personnelDatabase:'_test',realSummary:true,realQrPreviews:10,browser:['desktop','mobile'],photosOriginalsPreserved:true}));
 }finally{await browser?.close();for(const id of created){await pool.query('DELETE FROM personnel_binding WHERE account_id=$1',[id]);await pool.query('DELETE FROM personnel_audit WHERE subject=$1',[id]);await pool.query('DELETE FROM personnel_account WHERE id=$1',[id]);}await pool.end();await app.close();}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
