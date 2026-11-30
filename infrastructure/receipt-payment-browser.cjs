// Browser -> real Order Service -> PostgreSQL _test. No production orders or QR changes.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto'),{chromium,expect}=require('@playwright/test');require('reflect-metadata');
async function main(){
 const root=path.resolve(__dirname,'..'),env=require('dotenv').parse(fs.readFileSync(path.join(root,'.env'))),database=env.ORDER_TEST_DB_NAME||'saborfusion_order_test';
 assert.ok(database.endsWith('_test')&&database!==(env.ORDER_DB_NAME||'saborfusion_order'));
 const url=new URL('postgresql://localhost');url.hostname=env.ORDER_DB_HOST||'127.0.0.1';url.port=env.ORDER_DB_PORT||env.POSTGRES_PORT||'15432';url.username=env.ORDER_DB_USER||'order_service';url.password=env.ORDER_DB_PASSWORD;url.pathname='/'+database;
 const grant=randomUUID(),visit=randomUUID(),table=randomUUID();let credential='';
 const source=http.createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;const body=JSON.parse(raw||'{}');res.setHeader('Content-Type','application/json');if(body.token!==credential&&body.grantId!==grant){res.statusCode=401;res.end('{}');return;}res.end(JSON.stringify({grantId:grant,diningSessionId:visit,tableId:table,tableNumber:3,fulfillment:'DINE_IN',expiresAt:new Date(Date.now()+3600000).toISOString()}));});
 await new Promise(resolve=>source.listen(0,'127.0.0.1',resolve));
 Object.assign(process.env,env,{NODE_ENV:'test',ORDER_DATABASE_URL:url.toString(),ORDER_OUTBOX_ENABLED:'false',MENU_SERVICE_URL:'http://127.0.0.1:'+(env.MENU_PORT||3001),TABLE_SERVICE_URL:'http://127.0.0.1:'+source.address().port});
 const {NestFactory}=require('@nestjs/core'),{ValidationPipe}=require('@nestjs/common'),{AppModule}=require('../services/order-service/dist/app.module'),{PrismaService}=require('../services/order-service/dist/prisma.service');
 let app,browser;
 try{
 app=await NestFactory.create(AppModule,{logger:false});app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.listen(0,'127.0.0.1');const base=await app.getUrl(),db=app.get(PrismaService);
 browser=await chromium.launch({channel:'msedge'});const context=await browser.newContext({viewport:{width:390,height:900},reducedMotion:'reduce'}),page=await context.newPage();
 await page.route('**/api/tables/*',async route=>{const expiresAt=new Date(Date.now()+3600000).toISOString();if(route.request().url().endsWith('customer-session')){credential=route.request().postDataJSON().clientToken;return route.fulfill({json:{grantId:grant,tableNumber:3,fulfillment:'DINE_IN',expiresAt}});}return route.fulfill({json:{table:{number:3,label:'03',capacity:4},session:{status:'OPEN',expiresAt},qrActive:true,fulfillment:'dine-in',orderingEnabled:false}});});
 await page.route('**/api/orders**',async route=>{const u=new URL(route.request().url());return route.fulfill({response:await route.fetch({url:base+u.pathname.slice(4)+u.search})});});
 await page.route('**/api/orders/**',async route=>{const u=new URL(route.request().url());return route.fulfill({response:await route.fetch({url:base+u.pathname.slice(4)+u.search})});});
 await page.route('**/api/documents/**',async route=>{const u=new URL(route.request().url());return route.fulfill({response:await route.fetch({url:base+u.pathname.slice(4)+u.search})});});
 await page.goto('http://127.0.0.1:5173/#qr='+'f'.repeat(64));await expect(page.getByText('Mesa 3 activa')).toBeVisible();await page.getByRole('searchbox').fill('lomo');await page.getByRole('button',{name:'Agregar Lomo saltado al carrito',exact:true}).click();await page.getByRole('button',{name:'Abrir carrito, 1 producto'}).click();await page.getByRole('button',{name:'Revisar pedido',exact:true}).click();
 const type=page.getByLabel('Tipo de documento');await expect(type).toHaveValue('BOLETA');assert.equal(await type.evaluate(el=>getComputedStyle(el).color),'rgb(242, 233, 218)');
 await page.getByText('Añadir nombre o DNI (opcional)',{exact:true}).click();await page.getByLabel('DNI para la boleta').fill('12345678');await page.getByRole('button',{name:'Continuar al pago simulado',exact:true}).click();await page.getByRole('button',{name:'Simular pago digital',exact:true}).click();
 await expect(page.locator('.customer-receipt-dialog .cash-ticket')).toBeVisible();await expect(page.locator('.cash-ticket').getByText('12345678',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Imprimir',exact:true})).toBeVisible();
 const documents=await db.demoDocument.findMany({where:{ownerGrantId:grant,diningSessionId:visit},include:{payments:true}});assert.equal(documents.length,1);const doc=documents[0];assert.equal(doc.payments.length,1);assert.equal(doc.kind,'BOLETA');assert.equal((await db.checkout.findUniqueOrThrow({where:{id:doc.payments[0].checkoutId}})).status,'PAID');
 const label=await page.locator('.cash-ticket-number b').innerText();assert.equal(label,doc.series+'-'+doc.number.toString().padStart(8,'0'));
 const replay=await fetch(base+'/orders/checkouts/'+doc.payments[0].checkoutId+'/demo-pay',{method:'POST',headers:{Authorization:'Bearer '+credential}});assert.equal(replay.status,200);assert.equal(await db.demoDocument.count({where:{ownerGrantId:grant}}),1);
 const pdf=await fetch(base+'/documents/'+doc.id+'/pdf?format=80MM',{headers:{Authorization:'Bearer '+credential}});assert.equal(pdf.status,200);assert.equal(pdf.headers.get('content-type'),'application/pdf');
 const output=path.join(root,'.cache/receipt-payment');fs.mkdirSync(output,{recursive:true});await page.screenshot({path:path.join(output,'boleta-al-pagar.png')});console.log('OK: móvil -> DNI antes del pago -> pago digital -> boleta automática -> PDF privado; reintento sin duplicación. PostgreSQL _test, sin pedidos de producción.');
 }finally{
 await browser?.close();
 if(app){const db=app.get(require('../services/order-service/dist/prisma.service').PrismaService),docs=await db.demoDocument.findMany({where:{diningSessionId:visit},select:{id:true}}),ids=docs.map(d=>d.id),orders=await db.order.findMany({where:{diningSessionId:visit},select:{id:true}}),orderIds=orders.map(o=>o.id);
 await db.documentAudit.deleteMany({where:{documentId:{in:ids}}});await db.documentPayment.deleteMany({where:{documentId:{in:ids}}});await db.documentOrder.deleteMany({where:{documentId:{in:ids}}});await db.demoDocument.deleteMany({where:{id:{in:ids}}});await db.checkout.deleteMany({where:{diningSessionId:visit}});await db.orderStatusEvent.deleteMany({where:{orderId:{in:orderIds}}});await db.outboxEvent.deleteMany({where:{orderId:{in:orderIds}}});await db.orderItem.deleteMany({where:{orderId:{in:orderIds}}});await db.order.deleteMany({where:{id:{in:orderIds}}});await db.sessionCheckoutGate.deleteMany({where:{sessionId:visit}});await app.close();}
 source.closeAllConnections();await new Promise(resolve=>source.close(resolve));
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
