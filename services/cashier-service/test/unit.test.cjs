require('reflect-metadata');
const {test}=require('node:test');const assert=require('node:assert/strict');
const {ConfigService}=require('@nestjs/config');
const {CashierAuth,digest}=require('../dist/auth');
const {CashierSource}=require('../dist/source');
const {CashierConsumer}=require('../dist/realtime');
test('la sesión de caja es aleatoria, guarda solo el hash y rechaza otras credenciales',async()=>{
 const rows=new Map();const store={query:async(sql,args)=>{
  if(sql.startsWith('INSERT'))rows.set(args[0],new Date(args[1]));
  if(sql.startsWith('SELECT'))return {rows:rows.has(args[0])?[{expires_at:rows.get(args[0])}]:[]};
  if(sql.startsWith('DELETE'))rows.delete(args[0]);return {rows:[]};
 }};
 const auth=new CashierAuth(store,new ConfigService({CASHIER_ACCESS_KEY:'a'.repeat(48)}));
 await assert.rejects(auth.login('incorrecta'),e=>e.status===401);
 const session=await auth.login('a'.repeat(48));assert.match(session.token,/^[a-f0-9]{64}$/);assert.ok(rows.has(digest(session.token)));assert.ok(!rows.has(session.token));
 assert.equal((await auth.verify(session.token)).role,'cashier');await assert.rejects(auth.verify('b'.repeat(64)),e=>e.status===401);
 await auth.logout('Bearer '+session.token);await assert.rejects(auth.verify(session.token),e=>e.status===401);
});
test('RabbitMQ confirma después de persistir y no avisa duplicados',async()=>{
 const seen=new Set(),calls=[];
 const consumer=new CashierConsumer(new ConfigService(), {insertEvent:async id=>{calls.push('persist');if(seen.has(id))return;seen.add(id);return '1';}}, {changed:()=>calls.push('notify')});
 const channel={ack:()=>calls.push('ack')};const message={content:Buffer.from(JSON.stringify({eventId:'09502f26-7eb7-4ba0-b4cc-bd1898df12e3',type:'order.ready'})),properties:{headers:{}}};
 await consumer.handle(channel,message);assert.deepEqual(calls,['persist','ack','notify']);calls.length=0;
 await consumer.handle(channel,message);assert.deepEqual(calls,['persist','ack']);
});
test('fallos de persistencia reintentan de forma controlada y mensajes inválidos van a dead-letter',async()=>{
 const consumer=new CashierConsumer(new ConfigService(), {insertEvent:async()=>{throw Error('DB offline');}},{});let target='',acked=false;
 const channel={sendToQueue:(queue,_body,_options,callback)=>{target=queue;callback(null);},ack:()=>{acked=true;}};
 const msg={content:Buffer.from(JSON.stringify({eventId:'09502f26-7eb7-4ba0-b4cc-bd1898df12e3',type:'order.ready'})),properties:{headers:{}}};
 await consumer.handle(channel,msg);assert.equal(target,'cashier.retry');assert.equal(acked,true);
 await consumer.handle(channel,{...msg,properties:{headers:{'x-cashier-attempt':3}}});assert.equal(target,'cashier.dead');
 await consumer.handle(channel,{...msg,content:Buffer.from('invalid')});assert.equal(target,'cashier.dead');
});
test('una clave de reintento nunca se reutiliza para otro importe o método',async()=>{
 const source=new CashierSource({}, {query:async sql=>({rows:sql.startsWith('SELECT')?[{request_hash:'different',status:'PENDING'}]:[]})});
 await assert.rejects(source.command('checkouts/example/settle',{id:'a'.repeat(64)},{method:'CASH',receivedCents:2000},'uuid'),e=>e.status===409);
});
