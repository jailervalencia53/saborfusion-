import { Body, Controller, Header, Headers, Injectable, OnModuleDestroy, OnModuleInit, Post, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';
import { createHash, timingSafeEqual } from 'node:crypto';
import * as amqp from 'amqplib';
import { PrismaService } from './prisma.service';

class ReceiptQuery { @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsUUID(undefined,{each:true}) orderIds!:string[]; }
@Controller('internal/tracking')
export class CustomerReceiptsController {
  constructor(private readonly db:PrismaService,private readonly config:ConfigService){}
  @Post('receipts') @Header('Cache-Control','no-store')
  async receipts(@Body() body:ReceiptQuery,@Headers('authorization') auth?:string){
    const key=this.config.get<string>('KITCHEN_TRACKING_SERVICE_KEY');const hash=(s:string)=>createHash('sha256').update(s).digest();
    if(!key||!auth?.startsWith('Bearer ')||auth.length>256||!timingSafeEqual(hash(key),hash(auth.slice(7))))throw new UnauthorizedException();
    const rows=await this.db.kitchenTicket.findMany({where:{id:{in:body.orderIds}},select:{id:true,receivedAt:true}});
    return {data:rows};
  }
}

@Injectable()
export class ReceiptPublisher implements OnModuleInit,OnModuleDestroy {
  private timer?:NodeJS.Timeout;private busy=false;private stopping=false;private connection?:amqp.ChannelModel;private channel?:amqp.ConfirmChannel;
  constructor(private readonly db:PrismaService,private readonly config:ConfigService){}
  onModuleInit(){if(this.config.get<boolean>('KITCHEN_RECEIPT_OUTBOX_ENABLED')){this.timer=setInterval(()=>void this.tick(),1000);this.timer.unref();}}
  async onModuleDestroy(){this.stopping=true;clearInterval(this.timer);while(this.busy)await new Promise(resolve=>setTimeout(resolve,30));await this.connection?.close().catch(()=>{});}
  async publish(event:{id:string;orderId:string;occurredAt:Date}){
    if(!this.channel){
      const url=new URL('amqp://localhost');url.hostname=this.config.getOrThrow('RABBITMQ_HOST');url.port=String(this.config.get('RABBITMQ_PORT'));url.username=this.config.getOrThrow('RABBITMQ_USER');url.password=this.config.getOrThrow('RABBITMQ_PASSWORD');url.pathname='/'+encodeURIComponent(this.config.getOrThrow('RABBITMQ_VHOST'));url.searchParams.set('heartbeat','10');
      const connection=await amqp.connect(url.toString(),{timeout:4000});this.connection=connection;connection.on('error',()=>{});connection.on('close',()=>{this.connection=undefined;this.channel=undefined;});
      const channel=await connection.createConfirmChannel();this.channel=channel;channel.on('error',()=>{});channel.on('close',()=>{this.channel=undefined;});
      await channel.assertExchange('saborfusion.orders','topic',{durable:true});await channel.assertQueue('customer.order.tracking',{durable:true});await channel.bindQueue('customer.order.tracking','saborfusion.orders','order.kitchen.received');
    }
    const channel=this.channel;let returned=false;const onReturn=()=>{returned=true;};channel.on('return',onReturn);
    try{
      await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Confirm timeout')),5000);channel.publish('saborfusion.orders','order.kitchen.received',Buffer.from(JSON.stringify({eventId:event.id,type:'order.kitchen.received',version:1,orderId:event.orderId,occurredAt:event.occurredAt.toISOString()})),{persistent:true,mandatory:true,messageId:event.id,contentType:'application/json'},error=>{clearTimeout(timer);error?reject(error):resolve();});});
      if(returned)throw Error('Unroutable receipt');
    }finally{channel.removeListener('return',onReturn);}
  }
  async tick(){
    if(this.busy||this.stopping)return;this.busy=true;
    try{await this.db.$transaction(async tx=>{
      const [event]=await tx.$queryRaw<{id:string;orderId:string;occurredAt:Date}[]>`SELECT id,"orderId","occurredAt" FROM "ReceiptOutbox" WHERE "publishedAt" IS NULL AND "nextAttemptAt"<=NOW() ORDER BY "occurredAt" FOR UPDATE SKIP LOCKED LIMIT 1`;
      if(!event)return;
      try{await this.publish(event);await tx.receiptOutbox.update({where:{id:event.id},data:{publishedAt:new Date(),attempts:{increment:1}}});}
      catch{await this.connection?.close().catch(()=>{});this.channel=undefined;await tx.receiptOutbox.update({where:{id:event.id},data:{attempts:{increment:1},nextAttemptAt:new Date(Date.now()+5000)}});}
    },{timeout:15000});}catch{/* Retry without dropping the committed receipt. */}finally{this.busy=false;}
  }
}
