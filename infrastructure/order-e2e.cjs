// Verificación de desarrollo: crea un pedido real; nunca elimina datos del restaurante.
const {join}=require('node:path');const fs=require('node:fs');const {Client}=require('pg');
require('dotenv').config({path:join(__dirname,'../.env'),quiet:true});
const directory=join(__dirname,'../.cache');
async function api(path,body){const response=await fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/admin/tables'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+process.env.TABLE_ADMIN_API_KEY,'Content-Type':'application/json'},...(body!==undefined?{body:JSON.stringify(body)}:{})});if(!response.ok)throw new Error('No se pudo preparar la sesión: HTTP '+response.status);return response.json();}
async function prepare(){
 const tables=(await api('')).data;const index=JSON.parse(fs.readFileSync(join(__dirname,'../qr-exports/index.json'),'utf8'));let table,qrUrl;
 for(const candidate of [...tables].reverse().filter(row=>row.active&&row.status==='AVAILABLE')){
  const entry=index.tables.find(row=>row.number===candidate.number);if(!entry)continue;
  const token=new URLSearchParams(new URL(entry.url).hash.slice(1)).get('qr');
  const response=await fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/tables/resolve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})});
  if(response.ok()){table=candidate;qrUrl=entry.url;break;}
 }
 if(!table)throw new Error('Se necesita una mesa libre con QR vigente para la prueba');
 const session=await api('/'+table.id+'/sessions',{});
 fs.mkdirSync(directory,{recursive:true});fs.writeFileSync(join(directory,'order-e2e.json'),JSON.stringify({qrUrl,sessionId:session.id,tableNumber:table.number}),{mode:0o600});
 console.log('Visita y QR de prueba preparados. No se muestran credenciales.');
}
async function verify(id){
 if(!/^[0-9a-f-]{36}$/.test(id||''))throw new Error('Identificador requerido');
 const client=new Client({host:process.env.ORDER_DB_HOST||'127.0.0.1',port:Number(process.env.ORDER_DB_PORT||process.env.POSTGRES_PORT||15432),user:process.env.ORDER_DB_USER||'order_service',password:process.env.ORDER_DB_PASSWORD,database:process.env.ORDER_DB_NAME||'saborfusion_order'});await client.connect();
 try{
  const orders=await client.query('SELECT "id","tableNumber","status","totalCents","idempotencyKey" FROM "Order" WHERE "id"=$1',[id]);if(orders.rowCount!==1)throw new Error('Pedido no persistido');const order=orders.rows[0];
  const items=await client.query('SELECT "quantity","unitPriceCents","subtotalCents","notes" FROM "OrderItem" WHERE "orderId"=$1',[id]);if(!items.rowCount)throw new Error('Sin detalle');
  let total=0n;for(const item of items.rows){if(BigInt(item.subtotalCents)!==BigInt(item.unitPriceCents)*BigInt(item.quantity))throw new Error('Subtotal inválido');total+=BigInt(item.subtotalCents);}if(total!==BigInt(order.totalCents))throw new Error('Total inválido');
  const duplicate=await client.query('SELECT count(*)::int AS count FROM "Order" WHERE "idempotencyKey"=$1',[order.idempotencyKey]);if(duplicate.rows[0].count!==1)throw new Error('Duplicado');
  let event;for(let attempt=0;attempt<15;attempt++){event=(await client.query('SELECT "id","publishedAt","attempts" FROM "OutboxEvent" WHERE "orderId"=$1',[id])).rows[0];if(event?.publishedAt)break;await new Promise(resolve=>setTimeout(resolve,500));}
  if(!event?.publishedAt)throw new Error('Evento no confirmado por RabbitMQ');
  const result={id:order.id,tableNumber:order.tableNumber,status:order.status,totalCents:Number(order.totalCents),items:items.rows.length,eventPublished:true,eventId:event.id};
  let previous=[];try{previous=JSON.parse(fs.readFileSync(join(directory,'orders-verification.json'),'utf8'));}catch{}
  if(!previous.some(row=>row.id===id))previous.push(result);fs.writeFileSync(join(directory,'orders-verification.json'),JSON.stringify(previous,null,2));console.log(JSON.stringify(result));
 }finally{await client.end();}
}
(process.argv[2]==='prepare'?prepare():process.argv[2]==='verify'?verify(process.argv[3]):Promise.reject(new Error('Usar prepare o verify <id>'))).catch(error=>{console.error(error.message);process.exitCode=1;});
