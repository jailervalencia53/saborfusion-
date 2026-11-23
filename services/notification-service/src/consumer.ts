import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import * as amqp from 'amqplib';
import { parseReady } from './events';
import { StaffSocket } from './socket';
import { NotificationStore } from './store';

@Injectable()
export class ReadyConsumer implements OnModuleInit, OnModuleDestroy {
  private logger = new Logger(ReadyConsumer.name);
  private timer?: NodeJS.Timeout;
  private connection?: amqp.ChannelModel;
  private connecting = false;
  private stopping = false;
  private tasks = new Set<Promise<void>>();
  ready = false;

  constructor(private readonly store: NotificationStore, private readonly socket: StaffSocket) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.connect(), 3000);
    this.timer.unref();
    void this.connect();
  }

  private async connect() {
    if (this.connecting || this.connection || this.stopping) return;
    this.connecting = true;
    try {
      const url = new URL('amqp://localhost');
      url.hostname = process.env.RABBITMQ_HOST!;
      url.port = process.env.RABBITMQ_PORT || '5672';
      url.username = process.env.RABBITMQ_USER!;
      url.password = process.env.RABBITMQ_PASSWORD!;
      url.pathname = '/' + encodeURIComponent(process.env.RABBITMQ_VHOST!);
      url.searchParams.set('heartbeat', '10');
      const connection = await amqp.connect(url.toString(), {timeout: 4000});
      this.connection = connection;
      connection.on('error', () => {});
      connection.once('close', () => {
        if (this.connection === connection) { this.ready = false; this.connection = undefined; }
      });
      if (this.stopping) return await connection.close();
      const channel = await connection.createChannel();
      channel.on('error', () => {});
      channel.once('close', () => void connection.close().catch(() => {}));
      await channel.assertExchange('saborfusion.orders', 'topic', {durable: true});
      await channel.assertQueue('staff.order.ready', {durable: true});
      await channel.bindQueue('staff.order.ready', 'saborfusion.orders', 'order.ready');
      await channel.prefetch(1);
      await channel.consume('staff.order.ready', message => {
        if (!message) { this.ready = false; void connection.close().catch(() => {}); return; }
        const task = this.process(channel, message);
        this.tasks.add(task);
        void task.finally(() => this.tasks.delete(task));
      });
      this.ready = this.connection === connection;
    } catch {
      this.logger.warn('RabbitMQ no disponible; se reintentará');
      await this.connection?.close().catch(() => {});
    } finally { this.connecting = false; }
  }

  private async process(channel: amqp.Channel, message: amqp.ConsumeMessage) {
    const event = parseReady(message.content, message.properties.messageId);
    if (!event) {
      this.logger.warn('Evento READY inválido');
      try { channel.reject(message, false); } catch { /* Channel close requeues unacked messages. */ }
      return;
    }
    try {
      if (await this.store.insert(event)) this.socket.ready(event);
      channel.ack(message);
    } catch {
      await new Promise(resolve => setTimeout(resolve, 1500));
      try { channel.nack(message, false, true); } catch { /* Already requeued. */ }
    }
  }

  async onModuleDestroy() {
    this.stopping = true;
    clearInterval(this.timer);
    await this.connection?.close().catch(() => {});
    await Promise.allSettled(this.tasks);
  }
}
