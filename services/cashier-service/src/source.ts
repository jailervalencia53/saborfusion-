import { BadGatewayException, ConflictException, HttpException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { CashierStore } from './store';
import { digest,type CashierSession } from './auth';
@Injectable()
export class CashierSource {
 constructor(private readonly config:ConfigService,private readonly store:CashierStore){}
 async request(path:string,session:CashierSession,method='GET',body?:unknown,key?:string){
  let response:Response;
  try{response=await fetch(new URL('/internal/cashier/'+path,this.config.getOrThrow<string>('ORDER_SERVICE_URL')),{method,redirect:'error',signal:AbortSignal.timeout(25000),headers:{Authorization:'Bearer '+this.config.getOrThrow<string>('CASHIER_ORDER_SERVICE_KEY'),'X-Cashier-Actor':'cashier:'+session.id,'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});}
  catch{throw new BadGatewayException('No se pudo confirmar la respuesta. Actualiza y reintenta la misma operación; no vuelvas a cobrar.');}
  if(!response.ok){const payload:unknown=await response.json().catch(()=>({message:'No se pudo completar la operación.'}));throw new HttpException(payload as object,[400,401,403,404,409,429,503].includes(response.status)?response.status:502);}
  return response;
 }
 async snapshot(session:CashierSession){
  let response:Response;try{response=await fetch(new URL('/internal/staff/tables',this.config.getOrThrow<string>('TABLE_SERVICE_URL')),{headers:{Authorization:'Bearer '+this.config.getOrThrow<string>('TABLE_STAFF_SERVICE_KEY')},signal:AbortSignal.timeout(5000)});}catch{throw new BadGatewayException('Mesas sin conexión.');}
  if(!response.ok)throw new BadGatewayException('No se pudo sincronizar mesas.');
  const tables=await response.json() as {data:{id:string;number:number;capacity:number;active:boolean;status:string;session:{id:string;expiresAt:string}|null}[]};
  const data=await Promise.all(tables.data.map(async table=>({table,...(table.session?await(await this.request(`tables/${table.id}/visits/${table.session.id}`,session)).json() as object:{account:null,paidMethods:[],pending:[],orders:[]})})));
  return {data,syncedAt:new Date().toISOString()};
 }
 async command(path:string,session:CashierSession,body:unknown,key:string){
  const hash=digest(JSON.stringify({path,body}));
  await this.store.query('INSERT INTO cashier_operation(id,actor,request_key,request_hash,path) VALUES($1,$2,$3,$4,$5) ON CONFLICT(actor,request_key) DO NOTHING',[randomUUID(),session.id,key,hash,path]);
  const prior=(await this.store.query<{request_hash:string;status:string;result:unknown}>('SELECT request_hash,status,result FROM cashier_operation WHERE actor=$1 AND request_key=$2',[session.id,key])).rows[0]!;
  if(prior.request_hash!==hash)throw new ConflictException('Esta clave de reintento pertenece a otra operación.');
  if(prior.status==='CONFIRMED')return {...prior.result as object,replayed:true};
  const result:unknown=await(await this.request(path,session,'POST',body,key)).json();
  await this.store.query("UPDATE cashier_operation SET status='CONFIRMED',result=$3,confirmed_at=now() WHERE actor=$1 AND request_key=$2",[session.id,key,JSON.stringify(result)]);
  return result;
 }
}
