import { Injectable,OnModuleDestroy,OnModuleInit } from '@nestjs/common';
import * as amqp from 'amqplib';
import { CustomerAccessError,CustomerSocket } from './customer-socket';
import { parseTracking } from './customer-events';
@Injectable()
export class CustomerConsumer implements OnModuleInit,OnModuleDestroy {
  ready=false;private connection?:amqp.ChannelModel;private timer?:NodeJS.Timeout;private stopping=false;private connecting=false;private tasks=new Set<Promise<void>>();
  constructor(private readonly socket:CustomerSocket){}
  onModuleInit(){this.timer=setInterval(()=>void this.connect(),3000);this.timer.unref();void this.connect();}
  private async connect(){
    if(this.stopping||this.connecting||this.connection)return;this.connecting=true;
    try{
      const url=new URL('amqp://localhost');url.hostname=process.env.RABBITMQ_HOST!;url.port=process.env.RABBITMQ_PORT||'5672';url.username=process.env.RABBITMQ_USER!;url.password=process.env.RABBITMQ_PASSWORD!;url.pathname='/'+encodeURIComponent(process.env.RABBITMQ_VHOST!);url.searchParams.set('heartbeat','10');
      const connection=await amqp.connect(url.toString(),{timeout:4000});this.connection=connection;connection.on('error',()=>{});connection.once('close',()=>{if(this.connection===connection){this.connection=undefined;this.ready=false;this.socket.setStreamReady(false);}});
      if(this.stopping)return await connection.close();
      const channel=await connection.createConfirmChannel();channel.on('error',()=>{});channel.once('close',()=>void connection.close().catch(()=>{}));
      await channel.assertExchange('saborfusion.orders','topic',{durable:true});
      await channel.assertQueue('customer.order.tracking.dead',{durable:true});await channel.assertQueue('customer.order.tracking',{durable:true});
      for(const key of ['order.tracking.changed','order.kitchen.received'])await channel.bindQueue('customer.order.tracking','saborfusion.orders',key);
      await channel.assertQueue('customer.order.tracking.retry',{durable:true,arguments:{'x-message-ttl':3000,'x-dead-letter-exchange':'','x-dead-letter-routing-key':'customer.order.tracking'}});
      await channel.prefetch(1);
      await channel.consume('customer.order.tracking',message=>{if(!message){void connection.close().catch(()=>{});return;}const task=this.process(channel,message);this.tasks.add(task);void task.finally(()=>this.tasks.delete(task));});
      this.ready=true;this.socket.setStreamReady(true);
    }catch{await this.connection?.close().catch(()=>{});this.connection=undefined;this.ready=false;this.socket.setStreamReady(false);}finally{this.connecting=false;}
  }
  private send(channel:amqp.ConfirmChannel,queue:string,message:amqp.ConsumeMessage,attempts:number){
    return new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Confirm timeout')),5000);channel.sendToQueue(queue,message.content,{persistent:true,messageId:message.properties.messageId,headers:{attempts}},error=>{clearTimeout(timer);error?reject(error):resolve();});});
  }
  private async process(channel:amqp.ConfirmChannel,message:amqp.ConsumeMessage){
    const event=parseTracking(message.content,message.properties.messageId);
    try{
      if(!event){await this.send(channel,'customer.order.tracking.dead',message,0);channel.ack(message);return;}
      await this.socket.changed(event);channel.ack(message);
    }catch(error){
      try{
        // Missing historical/deleted test fixtures are permanent; source outages retry three times.
        const attempts=Number(message.properties.headers?.attempts)||0;
        const dead=error instanceof CustomerAccessError&&error.status===404||attempts>=3;
        await this.send(channel,dead?'customer.order.tracking.dead':'customer.order.tracking.retry',message,attempts+1);channel.ack(message);
      }catch{try{channel.nack(message,false,true);}catch{/* Redelivery after channel reconnect. */}}
    }
  }
  async onModuleDestroy(){this.stopping=true;clearInterval(this.timer);await this.connection?.close().catch(()=>{});await Promise.allSettled(this.tasks);}
}
