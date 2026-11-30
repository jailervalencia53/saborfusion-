import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WebSocketGateway,WebSocketServer, type OnGatewayInit } from '@nestjs/websockets';
import type { Server } from 'socket.io';
import * as amqp from 'amqplib';
import { isUUID } from 'class-validator';
import { CashierAuth } from './auth';
import { CashierStore } from './store';
@WebSocketGateway({path:'/cashier/socket.io',transports:['websocket']})
export class CashierSocket implements OnGatewayInit {
 @WebSocketServer() server!:Server;
 constructor(private readonly auth:CashierAuth,private readonly config:ConfigService){}
 afterInit(server:Server){
  server.use((socket,next)=>{void(async()=>{
   const allowed=this.config.getOrThrow<string>('CASHIER_ALLOWED_ORIGINS').split(',').map(v=>v.trim());
   if(!socket.handshake.headers.origin||!allowed.includes(socket.handshake.headers.origin))throw Error('Origen no autorizado.');
   socket.data.session=await this.auth.verify(socket.handshake.auth.token);next();
  })().catch(()=>next(Error('Acceso de caja inválido o vencido.')));});
  server.on('connection',socket=>{const session=socket.data.session as {id:string;expiresAt:string};void socket.join(['cashier','session:'+session.id]);const timer=setTimeout(()=>socket.disconnect(true),Math.max(0,Date.parse(session.expiresAt)-Date.now()));timer.unref();socket.on('disconnect',()=>clearTimeout(timer));});
 }
 changed(position?:string){this.server?.to('cashier').emit('cashier.changed',{position:position??null});}
 revoked(id:string){this.server?.in('session:'+id).disconnectSockets(true);}
}
@Injectable()
export class CashierConsumer implements OnModuleInit,OnModuleDestroy {
 connected=false;private busy=false;private stopping=false;private timer?:NodeJS.Timeout;
 private connection?:amqp.ChannelModel;private channel?:amqp.ConfirmChannel;
 constructor(private readonly config:ConfigService,private readonly store:CashierStore,private readonly socket:CashierSocket){}
 private name(suffix:string){return this.config.get<string>('CASHIER_QUEUE_PREFIX','cashier')+'.'+suffix;}
 onModuleInit(){this.timer=setInterval(()=>void this.connect(),3000);this.timer.unref();void this.connect();}
 async connect(){
  if(this.busy||this.connected||this.stopping)return;this.busy=true;
  try{
   const url=new URL('amqp://localhost');url.hostname=this.config.getOrThrow('RABBITMQ_HOST');url.port=String(this.config.getOrThrow('RABBITMQ_PORT'));url.username=this.config.getOrThrow('RABBITMQ_USER');url.password=this.config.getOrThrow('RABBITMQ_PASSWORD');url.pathname='/'+encodeURIComponent(this.config.getOrThrow('RABBITMQ_VHOST'));url.searchParams.set('heartbeat','10');
   const connection=await amqp.connect(url.toString(),{timeout:4000});this.connection=connection;
   connection.on('error',()=>{});connection.on('close',()=>{this.connected=false;});
   const channel=await connection.createConfirmChannel();this.channel=channel;channel.on('error',()=>{});
   const exchange=this.config.get<string>('CASHIER_EXCHANGE','saborfusion.orders');
   await channel.assertExchange(exchange,'topic',{durable:true});
   await channel.assertExchange(this.name('retry-return'),'direct',{durable:true});
   await channel.assertQueue(this.name('events'),{durable:true});
   for(const type of ['order.created','order.ready','order.tracking.changed','cashier.changed'])await channel.bindQueue(this.name('events'),exchange,type);
   await channel.bindQueue(this.name('events'),this.name('retry-return'),'retry');
   await channel.assertQueue(this.name('retry'),{durable:true,arguments:{'x-message-ttl':3000,'x-dead-letter-exchange':this.name('retry-return'),'x-dead-letter-routing-key':'retry'}});
   await channel.assertQueue(this.name('dead'),{durable:true});await channel.prefetch(1);
   await channel.consume(this.name('events'),message=>{if(message)void this.handle(channel,message).catch(()=>void connection.close().catch(()=>{}));},{noAck:false});
   this.connected=true;
  }catch{await this.connection?.close().catch(()=>{});this.connected=false;}finally{this.busy=false;}
 }
 async handle(channel:amqp.ConfirmChannel,message:amqp.ConsumeMessage){
  let valid=false;
  try{
   const event=JSON.parse(message.content.toString()) as {eventId:string;type:string};
   valid=message.content.length<=1024*1024&&isUUID(event.eventId)&&['order.created','order.ready','order.tracking.changed','cashier.changed'].includes(event.type);
   if(!valid)throw Error('Invalid event');
   const position=await this.store.insertEvent(event.eventId,event.type);
   channel.ack(message);if(position)this.socket.changed(position);
  }catch{
   const attempt=Number(message.properties.headers?.['x-cashier-attempt']||0);
   const queue=valid&&attempt<3?this.name('retry'):this.name('dead');
   await new Promise<void>((resolve,reject)=>{channel.sendToQueue(queue,message.content,{persistent:true,messageId:message.properties.messageId,headers:{'x-cashier-attempt':attempt+1}},error=>error?reject(error):resolve());});
   channel.ack(message);
  }
 }
 async onModuleDestroy(){this.stopping=true;if(this.timer)clearInterval(this.timer);await this.connection?.close().catch(()=>{});}
}
