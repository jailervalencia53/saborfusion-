// Visual read-only checks. All private financial/visit responses are fixtures.
const {chromium,expect}=require('@playwright/test'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const id='11111111-1111-4111-8111-111111111111',docId='22222222-2222-4222-8222-222222222222',date='2026-11-30T15:00:00Z',expiresAt=new Date(Date.now()+3600000).toISOString();
const order={id,version:1,status:'PREPARING',tableNumber:3,fulfillment:'DINE_IN',notes:'',createdAt:date,updatedAt:date,totalCents:3800,items:[{productId:docId,name:'Lomo saltado',quantity:1,notes:'Sin cebolla',unitPriceCents:3800,subtotalCents:3800}],history:[],kitchen:{available:true,received:true,receivedAt:date},payment:{method:'DEMO_DIGITAL',isDemo:true,paidAt:date,totalCents:3800}};
const summary={id:docId,kind:'BOLETA',label:'DEMO-BOLETA-00000001',status:'ISSUED',tableNumber:3,issuedAt:date,totalCents:'3800',paidCents:'3800',balanceCents:'0'};
const document={...summary,snapshot:{version:1,isDemo:true,receiver:{name:'Cliente',dni:'12345678'},orders:[{id,status:'PREPARING',createdAt:date}],lines:[{orderId:id,source:'ORDER',name:'Lomo saltado',quantity:1,notes:'Sin cebolla',unitPriceCents:'3800',subtotalCents:'3800'}],payments:[{method:'DEMO_DIGITAL',amountCents:'3800',paidAt:date}],notes:[],legacyUnverifiedCents:'0'}};
const account={id,tableNumber:3,state:'PAID',totalCents:'3800',paidCents:'3800',balanceCents:'0',reservedCents:'0',freeCents:'0',unverifiedCents:'0',paymentCount:1,charges:[],parts:[],operations:[],orders:[],endPayment:{enabled:false,blocked:true,reason:'No habilitado'}};
async function main(){const browser=await chromium.launch({channel:'msedge'}),output=path.resolve(__dirname,'../.cache/customer-panels');fs.mkdirSync(output,{recursive:true});try{
 for(const width of [1440,390,360]){const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',async route=>{const url=new URL(route.request().url()),p=url.pathname;let json;
 if(p.startsWith('/api/tables/'))json=p.endsWith('customer-session')?{grantId:id,tableNumber:3,fulfillment:'DINE_IN',expiresAt}:{table:{number:3,label:'03',capacity:4},session:{status:'OPEN',expiresAt},qrActive:true,fulfillment:'dine-in',orderingEnabled:false};
 else if(p==='/api/orders')json={data:[order],next:null,expiresAt};
 else if(p==='/api/account')json=account;
 else if(p==='/api/orders/'+id+'/documents')json={data:[summary],options:{dniRequired:false,dniThresholdCents:'0',facturaAddressRequired:false},expiresAt};
 else if(p==='/api/documents/'+docId)json=document;
 else if(p.startsWith('/api/reviews')||p.startsWith('/api/attention'))json={data:[]};
 else return route.continue();
 await route.fulfill({json});});
 await page.routeWebSocket('**/staff/socket.io/**',()=>{});
 await page.goto('http://127.0.0.1:5173/#qr='+'f'.repeat(64));await expect(page.getByText('Mesa 3 activa')).toBeVisible();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 const brand=await page.locator('.site-header .brand').boundingBox(),cart=await page.locator('.site-header .cart-trigger').boundingBox();assert.ok(brand.x+brand.width<=cart.x);if(width<900)assert.ok(brand.x<=16);
 await page.screenshot({path:path.join(output,'header-'+width+'.png')});
 await page.getByRole('button',{name:'Mis pedidos',exact:true}).click();await expect(page.getByText('Pedido '+id.slice(0,8),{exact:true})).toBeVisible().catch(async e=>{console.log(await page.locator('.my-orders-dialog').innerText());throw e;});
 let dialog=page.locator('.my-orders-dialog');assert.equal(await dialog.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(21, 17, 15)');assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));await page.screenshot({path:path.join(output,'pedidos-'+width+'.png')});
 await page.getByRole('button',{name:'Mi comprobante',exact:true}).click();await expect(page.getByText(summary.label,{exact:true})).toBeVisible();await expect(page.getByText('12345678',{exact:true})).toBeVisible();assert.ok(await page.locator('.customer-receipt-dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1));await page.screenshot({path:path.join(output,'boleta-'+width+'.png')});await page.keyboard.press('Escape');await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Mi cuenta',exact:true}).click();await expect(page.getByText('Total de la mesa',{exact:true})).toBeVisible();dialog=page.locator('.customer-account-dialog');assert.equal(await dialog.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(21, 17, 15)');assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));assert.doesNotMatch(await dialog.innerText(),/Partes y mis aportaciones|Selecciones compartidas/);await page.screenshot({path:path.join(output,'cuenta-'+width+'.png')});assert.deepEqual(errors,[]);await context.close();
 }console.log('OK: header, pedidos, cuenta y boleta con DNI a 1440, 390 y 360 px. Datos privados simulados; sin escrituras reales.');
 }finally{await browser.close();}}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
