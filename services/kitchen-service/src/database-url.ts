export function databaseUrl():string {
 if(process.env.KITCHEN_DATABASE_URL)return process.env.KITCHEN_DATABASE_URL;
 if(!process.env.KITCHEN_DB_PASSWORD)throw new Error('Define KITCHEN_DB_PASSWORD');
 const url=new URL('postgresql://localhost');url.hostname=process.env.KITCHEN_DB_HOST??'127.0.0.1';url.port=process.env.KITCHEN_DB_PORT??process.env.POSTGRES_PORT??'15432';url.username=process.env.KITCHEN_DB_USER??'kitchen_service';url.password=process.env.KITCHEN_DB_PASSWORD;url.pathname='/'+(process.env.KITCHEN_DB_NAME??'saborfusion_kitchen');return url.toString();
}
