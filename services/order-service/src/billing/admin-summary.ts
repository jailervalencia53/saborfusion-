import {Injectable} from '@nestjs/common';
import {PrismaService} from '../prisma.service';

export function salesPeriods(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const get=(key:string)=>parts.find(p=>p.type===key)!.value;
 const day=new Date(`${get('year')}-${get('month')}-${get('day')}T00:00:00-05:00`);
 const week=new Date(day.getTime()-((day.getUTCDay()+6)%7)*86400000);
 const month=new Date(`${get('year')}-${get('month')}-01T00:00:00-05:00`);
 return {day,week,month,earliest:new Date(Math.min(week.getTime(),month.getTime())),until:now};
}
@Injectable()
export class AdminSalesSummary {
 constructor(private readonly db:PrismaService){}
 async get(){const period=salesPeriods();return this.db.$transaction(async tx=>{
  const where={status:'PAID' as const,paidAt:{gte:period.earliest,lte:period.until}};
  const singles=await tx.checkout.findMany({where:{...where,sharedCharge:null},select:{totalCents:true,paidAt:true,method:true,settledMethod:true}});
  const parts=await tx.sharedPart.findMany({where,select:{amountCents:true,paidAt:true,method:true}});
  const payments=[...singles.map(p=>({cents:p.totalCents,at:p.paidAt!,method:p.settledMethod??p.method})),...parts.map(p=>({cents:p.amountCents,at:p.paidAt!,method:p.method??'UNKNOWN'}))];
  const total=(from:Date)=>payments.filter(p=>p.at>=from).reduce((sum,p)=>sum+p.cents,0n).toString();
  const monthPayments=payments.filter(p=>p.at>=period.month);
  const paidOrder={status:{not:'CANCELLED' as const},checkout:{is:{status:'PAID' as const,paidAt:{gte:period.month,lte:period.until}}}};
  const fulfillment=await tx.order.groupBy({by:['fulfillment'],where:paidOrder,_count:{_all:true}});
  const best=await tx.orderItem.groupBy({by:['productId','name'],where:{order:paidOrder},_sum:{quantity:true,subtotalCents:true},orderBy:{_sum:{quantity:'desc'}},take:5});
  const fiveStars=await tx.customerReview.count({where:{stars:5,createdAt:{gte:period.month,lte:period.until}}});
  const methods=[...new Set(monthPayments.map(p=>p.method))].map(method=>{const matches=monthPayments.filter(p=>p.method===method);return {method,count:matches.length,totalCents:matches.reduce((s,p)=>s+p.cents,0n).toString()};}).sort((a,b)=>b.count-a.count||Number(BigInt(b.totalCents)-BigInt(a.totalCents)));
  return {todayCents:total(period.day),weekCents:total(period.week),monthCents:total(period.month),fiveStars,
   dineIn:fulfillment.find(f=>f.fulfillment==='DINE_IN')?._count._all??0,takeaway:fulfillment.find(f=>f.fulfillment==='TAKEAWAY')?._count._all??0,
   methods,bestSellers:best.map(p=>({productId:p.productId,name:p.name,quantity:p._sum.quantity??0,totalCents:(p._sum.subtotalCents??0n).toString()})),
   timeZone:'America/Lima',generatedAt:period.until.toISOString(),period:{day:period.day.toISOString(),week:period.week.toISOString(),month:period.month.toISOString()},
   note:'Pagos confirmados de demostración, incluidos aportes parciales una sola vez. Los pedidos por modalidad y platos más vendidos corresponden a este mes, pagados y no cancelados. Las reseñas de cinco estrellas incluyen todas las registradas este mes.'};
 },{isolationLevel:'RepeatableRead'});}
}
