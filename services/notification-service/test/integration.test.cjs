const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { Client } = require('pg');
const { NotificationStore } = require('../dist/store.js');

test('PostgreSQL conserva avisos, ignora duplicados concurrentes y pagina', async () => {
  const root = resolve(__dirname, '../../..');
  process.loadEnvFile(resolve(root, '.env'));
  const database = 'saborfusion_notification_test';
  process.env.NOTIFICATION_DB_NAME = database;
  process.env.NOTIFICATION_DB_HOST = '127.0.0.1';
  process.env.NOTIFICATION_DB_PORT = process.env.POSTGRES_PORT || '15432';
  process.env.POSTGRES_USER ||= 'saborfusion_dev';
  process.env.POSTGRES_DB ||= 'saborfusion';
  const init = spawnSync(process.execPath, ['infrastructure/notification-db.cjs'], {cwd: root, stdio: 'inherit'});
  assert.equal(init.status, 0);
  const event = {eventId: randomUUID(), orderId: randomUUID(), tableId: randomUUID(), version: 1, type: 'order.ready', tableNumber: 10, occurredAt: new Date().toISOString()};
  const entries = Array.from({length: 100}, () => ({...event, eventId: randomUUID()}));
  const writer = new NotificationStore();
  const reader = new NotificationStore();
  try {
    await writer.onModuleInit();
    const outcomes = await Promise.all(Array.from({length: 8}, () => writer.insert(event)));
    assert.equal(outcomes.filter(Boolean).length, 1);
    for (const entry of entries) await writer.insert(entry);
    await reader.onModuleInit();
    const first = await reader.list();
    assert.equal(first.data.length, 100);
    assert.ok(first.next);
    assert.deepEqual((await reader.list(first.next)).data[0], event);
    await writer.archive(event.eventId);assert.equal(await writer.insert(event),false);
    const oldPage=await reader.list(first.next);assert.ok(!oldPage.data.some(e=>e.eventId===event.eventId));
    assert.ok((await reader.query('SELECT archived_at FROM staff_notification WHERE event_id=$1',[event.eventId])).rows[0].archived_at);
    await writer.archiveOrder(event.orderId);
    assert.equal((await reader.query('SELECT count(*)::int AS n FROM staff_notification WHERE payload->>\'orderId\'=$1 AND archived_at IS NULL',[event.orderId])).rows[0].n,0);
  } finally {
    await Promise.all([writer.onModuleDestroy(), reader.onModuleDestroy()]);
    const client = new Client({
      host: '127.0.0.1', port: Number(process.env.NOTIFICATION_DB_PORT),
      user: process.env.NOTIFICATION_DB_USER, password: process.env.NOTIFICATION_DB_PASSWORD, database,
    });
    await client.connect();
    try { await client.query('DELETE FROM staff_notification WHERE event_id = ANY($1::uuid[])', [[event, ...entries].map(entry => entry.eventId)]); }
    finally { await client.end(); }
  }
});
