import { OnModuleDestroy } from '@nestjs/common';
import { OnGatewayInit, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { Server } from 'socket.io';
import { StaffSession, WaiterAuth } from './auth';
import { ReadyEvent } from './events';

@WebSocketGateway({path: '/staff/socket.io', transports: ['websocket'], maxHttpBufferSize: 4096})
export class StaffSocket implements OnGatewayInit, OnModuleDestroy {
  @WebSocketServer() server!: Server;
  private readonly revoke = (id: string) => this.server.in('session:' + id).disconnectSockets(true);

  constructor(private readonly auth: WaiterAuth) {}

  afterInit(server: Server) {
    server.use((socket, next) => {
      try {
        const allowed = (process.env.STAFF_ALLOWED_ORIGINS ?? '').split(',').map(origin => origin.trim());
        const origin = socket.handshake.headers.origin;
        const session = this.auth.verify(socket.handshake.auth.token);
        if ((origin && !allowed.includes(origin)) || session.role !== 'waiter') return next(new Error('Acceso denegado'));
        socket.data.session = session;
        next();
      } catch { next(new Error('Acceso de mozos inválido o vencido')); }
    });
    server.on('connection', socket => {
      const session: StaffSession = socket.data.session;
      void socket.join(['staff:waiter', 'session:' + session.id]);
      const timer = setTimeout(() => socket.disconnect(true), Math.max(0, session.expiresAt - Date.now()));
      timer.unref();
      socket.once('disconnect', () => clearTimeout(timer));
    });
    this.auth.events.on('logout', this.revoke);
  }

  ready(event: ReadyEvent) { this.server?.to('staff:waiter').emit('staff.ready', event); }
  delivered(id: string) { this.server?.to('staff:waiter').emit('staff.delivered', {id}); }
  tableChanged(id:string){this.server?.to('staff:waiter').emit('staff.tables-changed',{tableId:id});}
  attention(event:{eventId:string;id:string;version:number}){this.server?.to('staff:waiter').emit('staff.attention.changed',event);}
  onModuleDestroy() { this.auth.events.off('logout', this.revoke); }
}
