require('reflect-metadata');
const {test}=require('node:test');const assert=require('node:assert/strict');const {randomUUID}=require('node:crypto');const {createServer}=require('node:http');
const {Test}=require('@nestjs/testing');const {io}=require('socket.io-client');
const {CustomerSocket,CustomerSource,CustomerAccessError}=require('../dist/customer-socket');const {parseTracking}=require('../dist/customer-events');const {CustomerConsumer}=require('../dist/customer-consumer');
const tokenA='a'.repeat(64),tokenB='b'.repeat(64),grantA=randomUUID(),grantB=randomUUID(),orderA=randomUUID(),orderB=randomUUID();
const event=()=>({eventId:randomUUID(),type:'order.tracking.changed',version:1,orderId:orderA,clientGrantId:grantA,orderVersion:1,occurredAt:new Date().toISOString()});
test('contrato privado valida IDs, versión y messageId sin aceptar datos extra',()=>{
 const value=event();const encode=v=>Buffer.from(JSON.stringify(v));assert.deepEqual(parseTracking(encode(value),value.eventId),value);
 for(const bad of [{...value,orderVersion:-1},{...value,token:tokenA},{...value,occurredAt:'yesterday'},{...value,orderId:'wrong'}])assert.equal(parseTracking(encode(bad),value.eventId),null);
 assert.equal(parseTracking(encode(value),randomUUID()),null);
 const received={eventId:randomUUID(),type:'order.kitchen.received',version:1,orderId:orderA,occurredAt:new Date().toISOString()};assert.deepEqual(parseTracking(encode(received),received.eventId),received);
});
test('consumidor confirma después del envío y reintenta con límite y dead-letter sin perder el mensaje',async()=>{
 const calls=[];let fail=false;const consumer=new CustomerConsumer({changed:async()=>{calls.push('forward');if(fail)throw new CustomerAccessError(503);}});
 const channel={ack:()=>calls.push('ack'),nack:()=>calls.push('nack'),sendToQueue:(queue,_body,_options,done)=>{calls.push(queue);done();return true;}};
 const value=event(),message={content:Buffer.from(JSON.stringify(value)),properties:{messageId:value.eventId,headers:{}}};
 await consumer.process(channel,message);assert.deepEqual(calls,['forward','ack']);calls.length=0;fail=true;
 await consumer.process(channel,message);assert.deepEqual(calls,['forward','customer.order.tracking.retry','ack']);calls.length=0;
 await consumer.process(channel,{...message,properties:{...message.properties,headers:{attempts:3}}});assert.deepEqual(calls,['forward','customer.order.tracking.dead','ack']);
});
test('Socket.IO autentica clientes, autoriza cada pedido, aísla la mesa compartida y revoca acceso',async()=>{
 let revoked=false,version=0;const internal='i'.repeat(48);const source=createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json');if(req.headers.authorization!=='Bearer '+internal){res.statusCode=401;res.end('{}');return;}
  if(req.url.endsWith('/audience')){const id=req.url.split('/')[4];res.end(JSON.stringify({grantId:id===orderA?grantA:grantB,version}));return;}
  let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);
  if(![tokenA,tokenB].includes(body.token)||revoked&&body.token===tokenA){res.statusCode=401;res.end('{}');return;}
  if(body.orderId&&(body.orderId===orderA?body.token!==tokenA:body.token!==tokenB)){res.statusCode=404;res.end('{}');return;}
  res.end(JSON.stringify({grantId:body.token===tokenA?grantA:grantB,expiresAt:new Date(Date.now()+60000).toISOString()}));
 });await new Promise(resolve=>source.listen(0,'127.0.0.1',resolve));
 process.env.ORDER_SERVICE_URL='http://127.0.0.1:'+source.address().port;process.env.ORDER_NOTIFICATION_SERVICE_KEY=internal;process.env.CUSTOMER_ALLOWED_ORIGINS='http://customer.test';
 const module=await Test.createTestingModule({providers:[CustomerSource,CustomerSocket]}).compile();const app=module.createNestApplication();await app.listen(0,'127.0.0.1');const url=await app.getUrl();const gateway=app.get(CustomerSocket);const sockets=[];
 const connect=(token,origin='http://customer.test')=>{const socket=io(url+'/customer',{path:'/staff/socket.io',auth:{token},transports:['websocket'],extraHeaders:{Origin:origin},reconnection:false,autoConnect:false});sockets.push(socket);return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Socket timeout')),5000);socket.once('connect',()=>{clearTimeout(timer);resolve(socket);});socket.once('connect_error',error=>{clearTimeout(timer);reject(error);});socket.connect();});};
 const once=(socket,name)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Event timeout')),5000);socket.once(name,value=>{clearTimeout(timer);resolve(value);});});
 const subscribe=(socket,id)=>new Promise(resolve=>socket.emit('customer.subscribe',id,resolve));
 try{
  await assert.rejects(connect('c'.repeat(64)));await assert.rejects(connect(tokenA,'http://foreign.test'));
  const a=await connect(tokenA),b=await connect(tokenB);assert.deepEqual(await subscribe(a,orderA),{ok:true,orderId:orderA});assert.deepEqual(await subscribe(a,orderB),{ok:false});
  let otherEvents=0;b.on('customer.order.changed',()=>otherEvents++);const received=once(a,'customer.order.changed');const value=event();await gateway.changed(value);
  assert.deepEqual(await received,{eventId:value.eventId,orderId:orderA,version:0});assert.equal(otherEvents,0);
  a.disconnect();version=3;const again=await connect(tokenA);const latest=once(again,'customer.order.changed');await gateway.changed(event());assert.equal((await latest).version,3);
  revoked=true;const expired=once(again,'customer.expired');await gateway.changed(event());await expired;assert.equal(otherEvents,0);
 }finally{for(const socket of sockets)socket.disconnect();await app.close();source.closeAllConnections();await new Promise(resolve=>source.close(resolve));}
});
