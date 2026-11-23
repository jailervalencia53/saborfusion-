import { OnModuleDestroy } from '@nestjs/common';
import { OnGatewayInit, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { Server } from 'socket.io';
import { StaffAuth } from './auth.service';
@WebSocketGateway({path:'/kitchen/socket.io',transports:['websocket'],maxHttpBufferSize:4096})
export class KitchenGateway implements OnGatewayInit,OnModuleDestroy {
 @WebSocketServer() server!:Server;
 constructor(private readonly auth:StaffAuth){}
 private readonly revoke=(hash:string)=>{this.server?.in('session:'+hash).disconnectSockets(true);};
 afterInit(server:Server){
  server.use((socket,next)=>{
   try{
    if(!this.auth.allowedOrigin(socket.handshake.headers.origin))return next(new Error('Origen no autorizado'));
    const session=this.auth.verify(socket.handshake.auth.token);socket.data.session=session;next();
   }catch{next(new Error('Acceso de cocina inválido o vencido'));}
  });
  server.on('connection',socket=>{
   const session=socket.data.session as {hash:string;expiresAt:number};void socket.join(['staff:kitchen','session:'+session.hash]);
   const timer=setTimeout(()=>socket.disconnect(true),Math.max(0,session.expiresAt-Date.now()));timer.unref();socket.on('disconnect',()=>clearTimeout(timer));
   // Socket is a notification channel only; mutations always pass HTTP authorization.
  });this.auth.events.on('revoked',this.revoke);
 }
 changed(id:string,version:number){this.server?.to('staff:kitchen').emit('kitchen.changed',{orderId:id,version});}
 onModuleDestroy(){this.auth.events.off('revoked',this.revoke);}
}
