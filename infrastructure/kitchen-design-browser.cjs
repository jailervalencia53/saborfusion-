// Read-only visual check: real menu photos, fixture login and kitchen tickets.
const {chromium,expect}=require('@playwright/test'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
async function main(){
 const response=await fetch('http://127.0.0.1:3000/api/products?limit=100&page=1');assert.ok(response.ok);const {data:products}=await response.json();assert.ok(products.length);
 const tickets=['PENDING','PREPARING','READY'].map((status,i)=>({id:`11111111-1111-4111-8111-11111111111${i}`,tableNumber:i+1,fulfillment:'DINE_IN',status,orderStatus:status,orderVersion:i,active:true,orderedAt:new Date(Date.now()-8*60000).toISOString(),notes:'Poco picante para toda la mesa',items:products.slice(0,2).map((p,j)=>({productId:p.id,name:p.name,quantity:j+1,notes:j?'Sin sal':'Sin cebolla, por favor'}))}));
 const browser=await chromium.launch({channel:'msedge'}),output=path.resolve(__dirname,'../.cache/kitchen-design');fs.mkdirSync(output,{recursive:true});
 try{for(const width of [1440,820,390]){const context=await browser.newContext({viewport:{width,height:1000},reducedMotion:'reduce'}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.routeWebSocket('**/kitchen/socket.io/**',()=>{});
 await page.route('**/api/personal/login',route=>route.fulfill({json:{role:'KITCHEN',session:{role:'kitchen',token:'a'.repeat(64),expiresAt:new Date(Date.now()+3600000).toISOString()}}}));
 await page.route('**/api/kitchen/**',route=>{assert.equal(route.request().method(),'GET','No mutations allowed in visual test');return route.fulfill({json:{data:tickets,sourceAvailable:true,brokerConnected:true,lastSync:new Date().toISOString()}});});
 await page.goto('http://127.0.0.1:5173/cocina');await page.getByLabel('Contraseña',{exact:true}).fill('Clave ficticia de prueba');await page.getByRole('button',{name:/Entrar/}).click();await expect(page.getByRole('heading',{name:'Mesa 01'})).toBeVisible();
 await expect(page.getByText('Sin cebolla, por favor').first()).toBeVisible();await expect(page.getByText('Poco picante para toda la mesa').first()).toBeVisible();
 const photo=page.locator('.kitchen-dish-photo img').first();await expect.poll(()=>photo.evaluate(img=>img.complete&&img.naturalWidth>0&&!img.src.endsWith('menu-placeholder.svg'))).toBe(true);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.ok(await page.locator('.kitchen-workspace').evaluate(el=>getComputedStyle(el,'::before').backgroundImage.includes('fondo4.jpg')));
 await page.screenshot({path:path.join(output,'cocina-'+width+'.png'),fullPage:true});await page.getByRole('button',{name:/En preparación/}).click();await expect(page.getByRole('heading',{name:'Mesa 02'})).toBeVisible();await expect(page.getByRole('heading',{name:'Mesa 01'})).toHaveCount(0);assert.deepEqual(errors,[]);await context.close();
 }console.log('OK: cocina a 1440, 820 y 390 px, fondo4, fotos reales, notas por plato/pedido y filtros. Sin escrituras ni acceso real de personal.');
 }finally{await browser.close();}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
