// Read-only development verifier. Never prints credentials or customer tokens.
const {Client}=require('pg');const {join}=require('node:path');
require('dotenv').config({path:join(__dirname,'../.env'),quiet:true});
async function main(){
 const id=process.argv[2];if(!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id||''))throw Error('UUID required');
 const db=new Client({host:process.env.ORDER_DB_HOST||'127.0.0.1',port:Number(process.env.ORDER_DB_PORT||process.env.POSTGRES_PORT||15432),user:process.env.ORDER_DB_USER,password:process.env.ORDER_DB_PASSWORD,database:process.env.ORDER_DB_NAME});
 await db.connect();try{
  const {rows:[row]}=await db.query('SELECT id,status,method,"totalCents","receivedCents","changeCents","orderId","isDemo" FROM "Checkout" WHERE id=$1',[id]);if(!row)throw Error('Checkout not found');
  const result={id:row.id,status:row.status,method:row.method,totalCents:Number(row.totalCents),receivedCents:row.receivedCents===null?null:Number(row.receivedCents),changeCents:row.changeCents===null?null:Number(row.changeCents),orderId:row.orderId,isDemo:row.isDemo,events:0,eventPublished:false,orderStatus:null};
  if(row.orderId){
   const {rows:[order]}=await db.query('SELECT status,"totalCents" FROM "Order" WHERE id=$1',[row.orderId]);if(order.totalCents!==row.totalCents)throw Error('Amount mismatch');result.orderStatus=order.status;
   const {rows:items}=await db.query('SELECT quantity,"unitPriceCents","subtotalCents" FROM "OrderItem" WHERE "orderId"=$1',[row.orderId]);let total=0n;
   for(const item of items){if(BigInt(item.unitPriceCents)*BigInt(item.quantity)!==BigInt(item.subtotalCents))throw Error('Subtotal mismatch');total+=BigInt(item.subtotalCents);}if(total!==BigInt(row.totalCents))throw Error('Total mismatch');
   const {rows:[events]}=await db.query('SELECT count(*)::int AS count,bool_and("publishedAt" IS NOT NULL) AS published FROM "OutboxEvent" WHERE "orderId"=$1 AND type=$2',[row.orderId,'order.created']);result.events=events.count;result.eventPublished=events.published===true;
   if(result.events!==1)throw Error('Duplicate or missing event');
  }
  console.log(JSON.stringify(result));
 }finally{await db.end();}
}
main().catch(()=>{console.error('Checkout verification failed; credentials omitted');process.exitCode=1;});
