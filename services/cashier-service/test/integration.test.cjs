require('reflect-metadata');
const {test,after}=require('node:test');const assert=require('node:assert/strict');const {randomUUID}=require('node:crypto');
const {ConfigService}=require('@nestjs/config');const {CashierStore}=require('../dist/store');const {CashierAuth}=require('../dist/auth');const {CashierSource}=require('../dist/source');
const {CashierConsumer}=require('../dist/realtime');
if(!process.env.CASHIER_DATABASE_URL||!new URL(process.env.CASHIER_DATABASE_URL).pathname.endsWith('_test'))throw Error('Solo base exclusiva _test.');
const config=new ConfigService({CASHIER_DATABASE_URL:process.env.CASHIER_DATABASE_URL,CASHIER_ACCESS_KEY:'a'.repeat(48)}),store=new CashierStore(config),auth=new CashierAuth(store,config);
after(()=>store.onModuleDestroy());
test('inbox PostgreSQL persiste una sola vez cuando RabbitMQ reenvía el mismo evento',async()=>{const id=randomUUID();const results=await Promise.all([store.insertEvent(id,'order.ready'),store.insertEvent(id,'order.ready')]);assert.equal(results.filter(Boolean).length,1);assert.equal((await store.query('SELECT count(*)::int AS total FROM cashier_inbox WHERE event_id=$1',[id])).rows[0].total,1);});
test('sesiones persistentes permiten validar, revocar y rechazar tokens ajenos',async()=>{const session=await auth.login('a'.repeat(48));assert.equal((await auth.verify(session.token)).role,'cashier');await assert.rejects(auth.verify('b'.repeat(64)));await auth.logout('Bearer '+session.token);await assert.rejects(auth.verify(session.token));});
test('un fallo después del cobro conserva la clave; el reintento confirma la auditoría sin recrear el pago',async()=>{
 const source=new CashierSource(config,store),session=await auth.login('a'.repeat(48)),actor=await auth.verify(session.token),key=randomUUID();let calls=0;
 source.request=async()=>{calls++;if(calls===1)throw Error('Respuesta perdida');return new Response(JSON.stringify({replayed:true,paid:true}));};
 await assert.rejects(source.command('checkouts/test/settle',actor,{method:'CASH',receivedCents:1000},key));
 assert.deepEqual(await source.command('checkouts/test/settle',actor,{method:'CASH',receivedCents:1000},key),{replayed:true,paid:true});
 await source.command('checkouts/test/settle',actor,{method:'CASH',receivedCents:1000},key);assert.equal(calls,2);
 await assert.rejects(source.command('checkouts/test/settle',actor,{method:'CARD'},key),e=>e.status===409);
 assert.equal((await store.query('SELECT status FROM cashier_operation WHERE actor=$1 AND request_key=$2',[actor.id,key])).rows[0].status,'CONFIRMED');await auth.logout('Bearer '+session.token);
});
test('RabbitMQ real: persiste antes de confirmar, deduplica y recupera eventos tras reconexión',async()=>{
 const path=require('node:path');const env=require('dotenv').parse(require('node:fs').readFileSync(path.resolve(__dirname,'../../../.env')));
 const amqp=require('amqplib'),prefix='cashier-test-'+randomUUID(),exchange=prefix+'.exchange';
 const config=new ConfigService({...env,RABBITMQ_HOST:'127.0.0.1',RABBITMQ_PORT:Number(env.RABBITMQ_PORT||5672),CASHIER_QUEUE_PREFIX:prefix,CASHIER_EXCHANGE:exchange});
 let notifications=0;const consumer=new CashierConsumer(config,store,{changed:()=>notifications++});
 const url=new URL('amqp://127.0.0.1');url.port=String(env.RABBITMQ_PORT||5672);url.username=env.RABBITMQ_USER;url.password=env.RABBITMQ_PASSWORD;url.pathname='/'+encodeURIComponent(env.RABBITMQ_VHOST||'saborfusion');
 const connection=await amqp.connect(url.toString()),channel=await connection.createConfirmChannel();
 const wait=async check=>{for(let i=0;i<100;i++){if(await check())return;await new Promise(r=>setTimeout(r,50));}throw Error('Timeout de integración RabbitMQ');};
 const publish=async id=>{channel.publish(exchange,'order.ready',Buffer.from(JSON.stringify({eventId:id,type:'order.ready'})),{persistent:true,messageId:id});await channel.waitForConfirms();};
 try{
  await consumer.connect();assert.equal(consumer.connected,true);
  const first=randomUUID();await publish(first);await publish(first);await wait(()=>notifications===1);
  assert.equal((await store.query('SELECT count(*)::int AS n FROM cashier_inbox WHERE event_id=$1',[first])).rows[0].n,1);
  await consumer.onModuleDestroy();const second=randomUUID();await publish(second);
  const recovered=new CashierConsumer(config,store,{changed:()=>notifications++});
  try{await recovered.connect();await wait(()=>notifications===2);assert.equal((await store.query('SELECT count(*)::int AS n FROM cashier_inbox WHERE event_id=$1',[second])).rows[0].n,1);}finally{await recovered.onModuleDestroy();}
 }finally{
  await consumer.onModuleDestroy();
  // Only temporary queues/exchanges created by this test; never existing restaurant resources.
  for(const suffix of ['events','retry','dead'])await channel.deleteQueue(prefix+'.'+suffix);
  await channel.deleteExchange(prefix+'.retry-return');await channel.deleteExchange(exchange);await connection.close();
 }
});
