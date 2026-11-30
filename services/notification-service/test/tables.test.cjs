const assert=require('node:assert/strict');
const {test}=require('node:test');
const {openWaiterTable,closeWaiterTable,updateWaiterGuests}=require('../dist/table-operations.js');
const tableId='11111111-1111-4111-8111-111111111111',sessionId='22222222-2222-4222-8222-222222222222';
function fixture(pages=[{data:[],next:null}],session={id:sessionId}){
 const calls=[];let index=0;
 const request=async(service,path,method='GET',body)=>{calls.push({service,path,method,body});if(path.endsWith('/close-check'))return {safeToClose:true};if(method==='POST')return {status:'CLOSED'};if(service==='TABLE')return {data:[{id:tableId,session}]};return pages[index++];};
 return {request,calls};
}
test('apertura acepta personas y rechaza cantidades inválidas y campos administrativos',async()=>{
 const {request,calls}=fixture();await openWaiterTable(tableId,{guestCount:4},request);assert.deepEqual(calls[0],{service:'TABLE',path:`/internal/staff/tables/${tableId}/sessions`,method:'POST',body:{guestCount:4}});
 for(const body of [{guestCount:0},{guestCount:31},{guestCount:1.5},{guestCount:'2'},{guestCount:2,capacity:8},null])assert.throws(()=>openWaiterTable(tableId,body,request),{status:400});
});
test('cierre exige la sesión vigente de esa mesa y no acepta otra visita',async()=>{
 for(const value of [null,{id:'another-session'}]){const {request,calls}=fixture(undefined,value);await assert.rejects(closeWaiterTable(tableId,sessionId,request),{status:409});assert.ok(!calls.some(call=>call.method==='POST'));}
});
test('actualizar comensales usa la visita concreta y rechaza cambios de QR y capacidad',async()=>{
 const {request,calls}=fixture();await updateWaiterGuests(tableId,sessionId,{guestCount:3},request);assert.deepEqual(calls[0],{service:'TABLE',path:`/internal/staff/tables/${tableId}/sessions/${sessionId}/guests`,method:'PATCH',body:{guestCount:3}});
 for(const body of [{guestCount:0},{guestCount:1,qrActive:true},{guestCount:2,capacity:8}])assert.throws(()=>updateWaiterGuests(tableId,sessionId,body,request),{status:400});
});
test('cada estado de pedido sin terminar bloquea el cierre sin escribir en mesas',async()=>{
 for(const status of ['PENDING','ACCEPTED','PREPARING','READY']){const {request,calls}=fixture([{data:[{diningSessionId:sessionId,status}],next:null}]);await assert.rejects(closeWaiterTable(tableId,sessionId,request),{status:409});assert.ok(!calls.some(call=>call.method==='POST'));}
});
test('consulta todas las páginas y detecta pedidos pendientes fuera de la primera',async()=>{
 const {request,calls}=fixture([{data:[{diningSessionId:sessionId,status:'DELIVERED'}],next:'next-page'},{data:[{diningSessionId:sessionId,status:'READY'}],next:null}]);await assert.rejects(closeWaiterTable(tableId,sessionId,request),{status:409});assert.match(calls[2].path,/after=next-page/);assert.ok(!calls.some(call=>call.method==='POST'));
});
test('cierra una visita resuelta conservando los pedidos anteriores',async()=>{
 const {request,calls}=fixture([{data:[{diningSessionId:'old-session',status:'PENDING'},{diningSessionId:sessionId,status:'DELIVERED'},{diningSessionId:sessionId,status:'CANCELLED'}],next:null}]);await closeWaiterTable(tableId,sessionId,request);assert.deepEqual(calls.at(-1),{service:'TABLE',path:`/internal/staff/tables/${tableId}/sessions/${sessionId}/close`,method:'POST',body:undefined});
});
test('fallos o respuestas incompletas de pedidos nunca permiten cerrar',async()=>{
 for(const page of [null,{data:[]},{data:'bad',next:null}]){const {request,calls}=fixture([page]);await assert.rejects(closeWaiterTable(tableId,sessionId,request),{status:503});assert.ok(!calls.some(call=>call.method==='POST'));}
 const {request,calls}=fixture([{data:[],next:'loop'},{data:[],next:'loop'}]);await assert.rejects(closeWaiterTable(tableId,sessionId,request),{status:503});assert.ok(!calls.some(call=>call.method==='POST'));
});
