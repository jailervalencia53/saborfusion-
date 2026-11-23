import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as amqp from 'amqplib';
import { TicketsService } from './tickets.service';
import { parseEvent,PermanentEventError } from './contracts';
@Injectable()
export class ConsumerService implements OnModuleInit,OnModuleDestroy {
 private readonly logger=new Logger(ConsumerService.name);private connection?:amqp.ChannelModel;private channel?:amqp.ConfirmChannel;
 private timer?:NodeJS.Timeout;private connecting=false;private stopping=false;connected=false;
 private readonly tasks=new Set<Promise<void>>();
 constructor(private readonly config:ConfigService,private readonly tickets:TicketsService){}
 private name(suffix:string){return (this.config.get<string>('KITCHEN_QUEUE_PREFIX')??'kitchen.order.created')+suffix;}
 private source(){return this.config.get<string>('KITCHEN_SOURCE_QUEUE')??'order.created';}
 onModuleInit(){if(this.config.get<boolean>('KITCHEN_CONSUMER_ENABLED')){this.timer=setInterval(()=>void this.connect(),3000);this.timer.unref();void this.connect();}}
 async connect(){
  if(this.connecting||this.connected||this.stopping)return;this.connecting=true;
  try{
   const url=new URL('amqp://localhost');url.hostname=this.config.getOrThrow<string>('RABBITMQ_HOST');url.port=String(this.config.get<number>('RABBITMQ_PORT'));url.username=this.config.getOrThrow<string>('RABBITMQ_USER');url.password=this.config.getOrThrow<string>('RABBITMQ_PASSWORD');url.pathname='/'+encodeURIComponent(this.config.getOrThrow<string>('RABBITMQ_VHOST'));url.searchParams.set('heartbeat','10');
   const connection=await amqp.connect(url.toString(),{timeout:4000});this.connection=connection;connection.on('error',()=>{});connection.on('close',()=>{if(this.connection===connection){this.connected=false;this.channel=undefined;}});
   const channel=await connection.createConfirmChannel();this.channel=channel;channel.on('error',()=>{});channel.on('close',()=>{if(this.channel===channel){this.channel=undefined;this.connected=false;void connection.close().catch(()=>{});}});
   const exchange=this.config.get<string>('KITCHEN_EXCHANGE')??'saborfusion.orders';
   await channel.assertExchange(exchange,'topic',{durable:true});
   // Do not change the arguments of the durable queue already created by Order Service.
   await channel.assertQueue(this.source(),{durable:true});await channel.bindQueue(this.source(),exchange,'order.created');
   await channel.assertQueue(this.name('.retry'),{durable:true});
   await channel.assertExchange(this.name('.dead-exchange'),'direct',{durable:true});await channel.assertQueue(this.name('.dead'),{durable:true});await channel.bindQueue(this.name('.dead'),this.name('.dead-exchange'),'order.created');
   await channel.prefetch(1);
   const consume=(message:amqp.ConsumeMessage|null)=>{
    if(!message){this.connected=false;void connection.close().catch(()=>{});return;}
    const task=this.handle(channel,message);this.tasks.add(task);void task.finally(()=>this.tasks.delete(task));
   };
   await channel.consume(this.source(),consume,{noAck:false});await channel.consume(this.name('.retry'),consume,{noAck:false});this.connected=true;
  }catch{this.connected=false;await this.connection?.close().catch(()=>{});this.logger.warn('RabbitMQ no disponible; reconexión programada');}finally{this.connecting=false;}
 }
 async handle(channel:amqp.ConfirmChannel,message:amqp.ConsumeMessage){
  try{await this.tickets.consume(parseEvent(message.content));channel.ack(message);}
  catch(error){
   const raw=message.properties.headers?.['x-kitchen-attempt'];const attempt=typeof raw==='number'&&Number.isInteger(raw)&&raw>=0?raw:0;
   const dead=error instanceof PermanentEventError||attempt>=this.config.getOrThrow<number>('KITCHEN_MAX_RETRIES');
   try{
    if(!dead)await new Promise(resolve=>setTimeout(resolve,this.config.getOrThrow<number>('KITCHEN_RETRY_DELAY_MS')));
    const headers={...message.properties.headers,'x-kitchen-attempt':attempt+1,'x-kitchen-failure':dead?'permanent-or-exhausted':'temporary'};
    await this.confirm(channel,dead?this.name('.dead-exchange'):'',dead?'order.created':this.name('.retry'),message.content,{persistent:true,mandatory:true,contentType:'application/json',...(message.properties.messageId?{messageId:message.properties.messageId}:{}),headers});
    channel.ack(message);
   }catch{if(this.channel===channel){this.connected=false;await this.connection?.close().catch(()=>{});}/* Unacked original is requeued by RabbitMQ. */}
  }
 }
 private async confirm(channel:amqp.ConfirmChannel,exchange:string,key:string,content:Buffer,options:amqp.Options.Publish){
  let returned=false;const onReturn=()=>{returned=true;};channel.on('return',onReturn);
  try{await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Confirm timeout')),5000);try{channel.publish(exchange,key,content,options,error=>{clearTimeout(timer);error?reject(error):resolve();});}catch(error){clearTimeout(timer);reject(error);}});if(returned)throw new Error('Unroutable');}finally{channel.off('return',onReturn);}
 }
 async onModuleDestroy(){this.stopping=true;if(this.timer)clearInterval(this.timer);await this.connection?.close().catch(()=>{});await Promise.allSettled(this.tasks);}
}
