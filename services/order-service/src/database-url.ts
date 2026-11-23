export function databaseUrl():string {
 if(process.env.ORDER_DATABASE_URL)return process.env.ORDER_DATABASE_URL;
 if(!process.env.ORDER_DB_PASSWORD)throw new Error('Define ORDER_DB_PASSWORD');
 const url=new URL('postgresql://localhost');url.hostname=process.env.ORDER_DB_HOST??'127.0.0.1';url.port=process.env.ORDER_DB_PORT??process.env.POSTGRES_PORT??'15432';url.username=process.env.ORDER_DB_USER??'order_service';url.password=process.env.ORDER_DB_PASSWORD;url.pathname='/'+(process.env.ORDER_DB_NAME??'saborfusion_order');return url.toString();
}
