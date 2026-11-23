import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { parseOrder,PermanentEventError,type OrderSnapshot } from './contracts';
export class OrderConflict extends Error {constructor(readonly current:OrderSnapshot){super('El pedido cambió; sincroniza antes de continuar');}}
@Injectable()
export class OrderClient {
 constructor(private readonly config:ConfigService){}
 private async request(path:string,body?:unknown):Promise<unknown>{
  let response:Response;
  try{response=await fetch(this.config.getOrThrow<string>('ORDER_SERVICE_URL')+'/internal/kitchen/orders'+path,{method:body?'PATCH':'GET',redirect:'error',headers:{Authorization:'Bearer '+this.config.getOrThrow<string>('ORDER_KITCHEN_SERVICE_KEY'),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(5000)});}catch{throw new ServiceUnavailableException('Order Service desconectado');}
  if(response.status===404)throw new PermanentEventError('Order not found');
  const data:unknown=await response.json();if(response.status===409)throw new OrderConflict(parseOrder((data as {current:unknown}).current));
  if(!response.ok)throw new ServiceUnavailableException('No se pudo verificar Order Service');return data;
 }
 async get(id:string){return parseOrder(await this.request('/'+encodeURIComponent(id)));}
 async page(after?:string){const value=await this.request(after?'?after='+encodeURIComponent(after):'') as {data:unknown[];next:string|null};if(!Array.isArray(value.data)||!(value.next===null||typeof value.next==='string'))throw new Error('Invalid order page');return {data:value.data.map(parseOrder),next:value.next};}
 async status(id:string,status:'PREPARING'|'READY',expectedVersion:number){return parseOrder(await this.request('/'+encodeURIComponent(id)+'/status',{status,expectedVersion}));}
}
