const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { WaiterAuth } = require('../dist/auth.js');
const { parseReady } = require('../dist/events.js');

test('acepta solo el contrato READY con ID de evento coincidente', () => {
  const event = {eventId: randomUUID(), orderId: randomUUID(), tableId: randomUUID(), version: 1, type: 'order.ready', tableNumber: 10, occurredAt: new Date().toISOString()};
  const encode = value => Buffer.from(JSON.stringify(value));
  assert.deepEqual(parseReady(encode(event), event.eventId), event);
  assert.equal(parseReady(encode({...event, type: 'order.created'}), event.eventId), null);
  assert.equal(parseReady(encode(event), randomUUID()), null);
  assert.equal(parseReady(encode({...event, tableNumber: 0}), event.eventId), null);
  assert.equal(parseReady(Buffer.alloc(3000), event.eventId), null);
});

test('el rol mozo requiere su clave y el token se revoca al salir', () => {
  process.env.STAFF_ACCESS_KEY = 'a'.repeat(48);
  const auth = new WaiterAuth();
  assert.throws(() => auth.login('b'.repeat(48)), {status: 401});
  const {token, role} = auth.login(process.env.STAFF_ACCESS_KEY);
  assert.equal(role, 'waiter');
  assert.equal(auth.bearer('Bearer ' + token).role, 'waiter');
  let revoked;
  auth.events.once('logout', value => { revoked = value; });
  auth.logout('Bearer ' + token);
  assert.ok(revoked);
  assert.throws(() => auth.verify(token), {status: 401});
});
