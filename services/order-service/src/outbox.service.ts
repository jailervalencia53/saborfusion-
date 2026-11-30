import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as amqp from 'amqplib';
import { PrismaService } from './prisma.service';
@Injectable()
export class OutboxService implements OnModuleInit,OnModuleDestroy {
  private readonly logger=new Logger(OutboxService.name);
  private timer?:NodeJS.Timeout;private busy=false;private stopping=false;
  private connection?:amqp.ChannelModel;private channel?:amqp.ConfirmChannel;
  connected=false;
  constructor(private readonly prisma:PrismaService,private readonly config:ConfigService){}
  onModuleInit(){if(this.config.get<boolean>('ORDER_OUTBOX_ENABLED')){this.timer=setInterval(()=>void this.tick(),1000);this.timer.unref();}}
  async onModuleDestroy(){this.stopping=true;if(this.timer)clearInterval(this.timer);while(this.busy)await new Promise(resolve=>setTimeout(resolve,50));await this.connection?.close().catch(()=>{});}
  async publish(payload:unknown,id:string,type:string){
    if(!this.channel){
      const url=new URL('amqp://localhost');url.hostname=this.config.getOrThrow<string>('RABBITMQ_HOST');url.port=String(this.config.get<number>('RABBITMQ_PORT'));url.username=this.config.getOrThrow<string>('RABBITMQ_USER');url.password=this.config.getOrThrow<string>('RABBITMQ_PASSWORD');url.pathname='/'+encodeURIComponent(this.config.getOrThrow<string>('RABBITMQ_VHOST'));
      url.searchParams.set('heartbeat','10');
      this.connection=await amqp.connect(url.toString(),{timeout:4000});
      this.connection.on('error',()=>{});this.connection.on('close',()=>{this.channel=undefined;this.connected=false;});
      this.channel=await this.connection.createConfirmChannel();
      this.channel.on('error',()=>{});this.channel.on('close',()=>{this.channel=undefined;this.connected=false;});
      await this.channel.assertExchange('saborfusion.orders','topic',{durable:true});
      await this.channel.assertQueue('order.created',{durable:true});
      await this.channel.bindQueue('order.created','saborfusion.orders','order.created');
      await this.channel.assertQueue('staff.order.ready',{durable:true});
      await this.channel.bindQueue('staff.order.ready','saborfusion.orders','order.ready');
      await this.channel.assertQueue('customer.order.tracking',{durable:true});
      await this.channel.bindQueue('customer.order.tracking','saborfusion.orders','order.tracking.changed');
      this.connected=true;
    }
    const channel=this.channel;
    let returned=false;const onReturn=()=>{returned=true;};channel.on('return',onReturn);
    try{
      await new Promise<void>((resolve,reject)=>{const timeout=setTimeout(()=>reject(new Error('Broker confirm timeout')),5000);channel.publish('saborfusion.orders',type,Buffer.from(JSON.stringify(payload)),{persistent:true,mandatory:true,contentType:'application/json',messageId:id,type},error=>{clearTimeout(timeout);error?reject(error):resolve();});});
      if(returned)throw new Error('Unroutable event');
    }finally{channel.removeListener('return',onReturn);}
  }
  async tick(){
    if(this.busy||this.stopping)return;this.busy=true;
    try{
      await this.prisma.$transaction(async tx=>{
        const events=await tx.$queryRaw<{id:string;type:string;payload:unknown}[]>`SELECT "id","type","payload" FROM "OutboxEvent" WHERE "publishedAt" IS NULL AND "nextAttemptAt"<=NOW() ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT 1`;
        const event=events[0];if(!event)return;
        try{await this.publish(event.payload,event.id,event.type);await tx.outboxEvent.update({where:{id:event.id},data:{publishedAt:new Date(),attempts:{increment:1}}});}
        catch{this.connected=false;await this.connection?.close().catch(()=>{});this.channel=undefined;this.connection=undefined;await tx.outboxEvent.update({where:{id:event.id},data:{attempts:{increment:1},nextAttemptAt:new Date(Date.now()+5000)}});this.logger.warn('Evento pendiente: se reintentará sin perder el pedido');}
      },{timeout:15000});
    }catch{this.logger.warn('Outbox temporalmente desconectado');}finally{this.busy=false;}
  }
}
