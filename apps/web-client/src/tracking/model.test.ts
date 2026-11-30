import { expect,it } from 'vitest';
import { acceptNotice,mergeSnapshot,timeline,validTrackedOrder,type Status } from './model';
import { fixture,firstId,secondId } from './fixtures.test-data';
it('valida importes históricos y rechaza respuestas incompletas o fechas inventadas',()=>{
 expect(validTrackedOrder(fixture())).toBe(true);for(const row of [fixture({totalCents:1}),fixture({version:-1}),fixture({createdAt:'yesterday'}),fixture({payment:{method:'CASH',isDemo:true,paidAt:'invalid',totalCents:3800}})])expect(validTrackedOrder(row)).toBe(false);
});
it('PENDING no implica recepción; ACCEPTED tampoco inventa el ACK de cocina',()=>{
 for(const status of ['PENDING','ACCEPTED'] as Status[]){const steps=timeline(fixture({status}));expect(steps[0]?.current).toBe(true);expect(steps[1]?.done).toBe(false);expect(steps[1]?.at).toBeNull();}
});
it('usa confirmación real de cocina y mapea preparación, listo y entrega',()=>{
 const received=fixture({kitchen:{available:true,received:true,receivedAt:'2026-11-29T12:01:00.000Z'}});expect(timeline(received)[1]?.current).toBe(true);
 for(const [status,index] of [['PREPARING',2],['READY',3],['DELIVERED',4]] as const){const steps=timeline(fixture({status,history:[]}));expect(steps[index]?.current).toBe(true);expect(steps[index]?.at).toBeNull();}
});
it('cancelados no se muestran entregados ni completan pasos inexistentes',()=>{
 const steps=timeline(fixture({status:'CANCELLED',version:1}));expect(steps.some(step=>step.current)).toBe(false);expect(steps[4]?.done).toBe(false);
});
it('ignora regresiones de versiones y conserva la recepción frente a respuestas antiguas',()=>{
 const ready=fixture({status:'READY',version:2,kitchen:{available:true,received:true,receivedAt:'2026-11-29T12:01:00.000Z'}});
 const merged=mergeSnapshot(ready,fixture());expect(merged.status).toBe('READY');expect(merged.version).toBe(2);expect(merged.kitchen.receivedAt).toBe(ready.kitchen.receivedAt);
 expect(mergeSnapshot(ready,fixture({status:'READY',version:2})).kitchen.received).toBe(true);
});
it('deduplica eventos y descarta notificaciones antiguas sin mezclar IDs',()=>{
 const seen=new Set<string>(),row=fixture({version:3});const value={eventId:secondId,orderId:firstId,version:3};expect(acceptNotice(value,seen,[row])).toBe(true);expect(acceptNotice(value,seen,[row])).toBe(false);
 expect(acceptNotice({eventId:firstId,orderId:firstId,version:1},seen,[row])).toBe(false);expect(acceptNotice({eventId:'bad',orderId:firstId,version:4},seen,[row])).toBe(false);
});
