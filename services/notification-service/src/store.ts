import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool } from 'pg';
import { ReadyEvent } from './events';

@Injectable()
export class NotificationStore implements OnModuleInit, OnModuleDestroy {
  private readonly db = new Pool({
    host: process.env.NOTIFICATION_DB_HOST, port: Number(process.env.NOTIFICATION_DB_PORT || 5432),
    user: process.env.NOTIFICATION_DB_USER, password: process.env.NOTIFICATION_DB_PASSWORD,
    database: process.env.NOTIFICATION_DB_NAME, connectionTimeoutMillis: 4000,
  });

  async onModuleInit() {
    this.db.on('error', () => {});
    await this.db.query(`CREATE TABLE IF NOT EXISTS staff_notification (
      position bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      event_id uuid NOT NULL UNIQUE, payload jsonb NOT NULL
    )`);
  }

  async insert(event: ReadyEvent) {
    const result = await this.db.query(
      'INSERT INTO staff_notification (event_id, payload) VALUES ($1, $2) ON CONFLICT (event_id) DO NOTHING',
      [event.eventId, event],
    );
    return result.rowCount === 1;
  }

  async list(before?: string) {
    const {rows} = await this.db.query<{position: string; payload: ReadyEvent}>(
      'SELECT position, payload FROM staff_notification WHERE ($1::bigint IS NULL OR position < $1) ORDER BY position DESC LIMIT 101',
      [before ?? null],
    );
    const page = rows.slice(0, 100);
    return {data: page.map(row => row.payload), next: rows.length > 100 ? page.at(-1)!.position : null};
  }

  async ping() { await this.db.query('SELECT 1'); }
  async onModuleDestroy() { await this.db.end(); }
}
