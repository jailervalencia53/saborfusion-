// Read-only development verification across two exclusive database connections.
const {Client}=require('pg');const fs=require('node:fs');const {join}=require('node:path');const assert=require('node:assert/strict');
require('dotenv').config({path:join(__dirname,'../.env'),quiet:true});
const cache=join(__dirname,'../.cache');
function connection(prefix){return new Client({host:process.env[prefix+'_DB_HOST']||'127.0.0.1',port:Number(process.env[prefix+'_DB_PORT']||process.env.POSTGRES_PORT||15432),user:process.env[prefix+'_DB_USER']||prefix.toLowerCase()+'_service',password:process.env[prefix+'_DB_PASSWORD'],database:process.env[prefix+'_DB_NAME']||'saborfusion_'+prefix.toLowerCase()});}
async function main(){
 const source=connection('ORDER'),kitchen=connection('KITCHEN');await source.connect();await kitchen.connect();
 try{
  const ids=process.argv[2]==='existing'?JSON.parse(fs.readFileSync(join(cache,'orders-verification.json'),'utf8')).map(row=>row.id):[process.argv[2]];
  assert.ok(ids.length>0&&ids.every(id=>/^[0-9a-f-]{36}$/.test(id)));
  const results=[];
  for(const id of ids){
   const order=(await source.query('SELECT "id","status","version","tableNumber","createdAt" FROM "Order" WHERE "id"=$1',[id])).rows[0];assert.ok(order);
   const tickets=(await kitchen.query('SELECT * FROM "KitchenTicket" WHERE "id"=$1',[id])).rows;assert.equal(tickets.length,1);const ticket=tickets[0];assert.equal(ticket.orderVersion,order.version);assert.equal(ticket.orderStatus,order.status);assert.equal(ticket.tableNumber,order.tableNumber);
   assert.equal(ticket.status,order.status==='PREPARING'?'PREPARING':['READY','DELIVERED'].includes(order.status)?'READY':'PENDING');assert.equal(ticket.active,!['DELIVERED','CANCELLED'].includes(order.status));
   const count=(await kitchen.query('SELECT count(*)::int AS count FROM "InboxEvent" WHERE "orderId"=$1',[id])).rows[0].count;assert.ok(count>=1,'RabbitMQ event must be persisted in the inbox');
   results.push({id,tableNumber:ticket.tableNumber,orderStatus:order.status,kitchenStatus:ticket.status,version:ticket.orderVersion,tickets:1,events:count});
  }
  fs.mkdirSync(cache,{recursive:true});fs.writeFileSync(join(cache,process.argv[2]==='existing'?'kitchen-existing-verification.json':'kitchen-latest-verification.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results));
 }finally{await source.end();await kitchen.end();}
}
main().catch(()=>{console.error('Kitchen verification failed; inspect service health and permissions. No credentials printed.');process.exitCode=1;});
