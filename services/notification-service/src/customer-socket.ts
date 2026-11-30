import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { OnGatewayInit, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { Namespace } from 'socket.io';
import { isUUID } from 'class-validator';
import type { TrackingEvent } from './customer-events';

export class CustomerAccessError extends Error {constructor(readonly status:number){super('Acceso de cliente no disponible');}}
@Injectable()
export class CustomerSource {
  private async request(path:string,body?:unknown){
    let response:Response;
    try{response=await fetch(new URL(path,process.env.ORDER_SERVICE_URL!),{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(5000),headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.ORDER_NOTIFICATION_SERVICE_KEY},...(body?{body:JSON.stringify(body)}:{})});}catch{throw new CustomerAccessError(503);}
    if(!response.ok)throw new CustomerAccessError(response.status);
    return response.json();
  }
  async authorize(token:unknown,orderId?:string,intent:'READ'|'CREATE'='READ'):Promise<{grantId:string;expiresAt:string;diningSessionId?:string;tableId?:string;tableNumber?:number}>{
    if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)||(orderId!==undefined&&!isUUID(orderId)))throw new CustomerAccessError(401);
    const value=await this.request('/internal/customer/authorize',{token,...(orderId?{orderId}:{}),...(intent==='CREATE'?{intent}:{})}) as {grantId?:string;expiresAt?:string};
    if(!isUUID(value.grantId)||typeof value.expiresAt!=='string'||!Number.isFinite(Date.parse(value.expiresAt))||Date.parse(value.expiresAt)<=Date.now())throw new CustomerAccessError(401);
    return value as {grantId:string;expiresAt:string};
  }
  async audience(id:string):Promise<{grantId:string;version:number}>{
    const value=await this.request(`/internal/customer/orders/${id}/audience`) as {grantId?:string;version?:number};
    if(!isUUID(value.grantId)||!Number.isInteger(value.version)||value.version!<0)throw new CustomerAccessError(503);
    return value as {grantId:string;version:number};
  }
}
function errorFor(error:unknown){const e=new Error('No se pudo autorizar el seguimiento') as Error&{data:unknown};e.data={code:error instanceof CustomerAccessError&&[401,403,404].includes(error.status)?'UNAUTHORIZED':'UNAVAILABLE'};return e;}
@WebSocketGateway({namespace:'/customer',path:'/staff/socket.io',transports:['websocket'],maxHttpBufferSize:4096})
export class CustomerSocket implements OnGatewayInit,OnModuleDestroy {
  @WebSocketServer() server!:Namespace;
  streamReady=false;
  constructor(private readonly source:CustomerSource){}
  afterInit(server:Namespace){
    server.use((socket,next)=>{
      const origin=socket.handshake.headers.origin;const allowed=(process.env.CUSTOMER_ALLOWED_ORIGINS??'').split(',').map(s=>s.trim());
      if(origin&&!allowed.includes(origin))return next(errorFor(new CustomerAccessError(401)));
      void this.source.authorize(socket.handshake.auth.token).then(access=>{socket.data.access=access;next();}).catch(error=>next(errorFor(error)));
    });
    server.on('connection',socket=>{
      const access=socket.data.access as {grantId:string;expiresAt:string};
      socket.data.privateToken=socket.handshake.auth.token;delete socket.handshake.auth.token;
      void socket.join('customer:'+access.grantId);socket.emit('customer.stream-status',{ready:this.streamReady});
      const expiry=setTimeout(()=>{socket.emit('customer.expired');socket.disconnect(true);},Math.max(0,Date.parse(access.expiresAt)-Date.now()));expiry.unref();
      const check=setInterval(()=>{void this.source.authorize(socket.data.privateToken).catch(error=>{if(error instanceof CustomerAccessError&&[401,403,404].includes(error.status)){socket.emit('customer.expired');socket.disconnect(true);}});},15000);check.unref();
      socket.on('customer.subscribe',(id:unknown,ack:unknown)=>{
        const reply=typeof ack==='function'?ack as (value:unknown)=>void:()=>{};
        if(typeof id!=='string'||!isUUID(id)||socket.rooms.size>=102){reply({ok:false});return;}
        void this.source.authorize(socket.data.privateToken,id).then(()=>{if(!socket.connected)return;void socket.join('order:'+id);reply({ok:true,orderId:id});}).catch(()=>reply({ok:false}));
      });
      socket.once('disconnect',()=>{clearTimeout(expiry);clearInterval(check);delete socket.data.privateToken;});
    });
  }
  setStreamReady(ready:boolean){this.streamReady=ready;for(const socket of this.server?.sockets.values()??[])socket.emit('customer.stream-status',{ready});}
  async changed(event:TrackingEvent){
    const audience=await this.source.audience(event.orderId);
    for(const socket of this.server?.sockets.values()??[]){
      if(!socket.rooms.has('customer:'+audience.grantId)&&!socket.rooms.has('order:'+event.orderId))continue;
      try{
        await this.source.authorize(socket.data.privateToken,event.orderId);
        if(socket.connected)socket.emit('customer.order.changed',{eventId:event.eventId,orderId:event.orderId,version:audience.version});
      }catch(error){
        if(error instanceof CustomerAccessError&&[401,403,404].includes(error.status)){socket.emit('customer.expired');socket.disconnect(true);}
        else if(socket.connected)socket.emit('customer.sync-required');
      }
    }
  }
  async attention(grantId:string,event:{eventId:string;id:string;version:number}){
    for(const socket of this.server?.sockets.values()??[]){
      if(!socket.rooms.has('customer:'+grantId))continue;
      try{const access=await this.source.authorize(socket.data.privateToken);if(access.grantId===grantId&&socket.connected)socket.emit('customer.attention.changed',event);}catch(error){if(error instanceof CustomerAccessError&&[401,403,404].includes(error.status)){socket.emit('customer.expired');socket.disconnect(true);}else throw error;}
    }
  }
  onModuleDestroy(){for(const socket of this.server?.sockets.values()??[])socket.disconnect(true);}
}
