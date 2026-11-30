import {Banknote,CalendarDays,Clock3,ShoppingBag,Star,UtensilsCrossed} from 'lucide-react';
import {billingMoney} from '@/billing/api';
import {paymentMethods} from '@/cashier/model';
import {useAdminData} from './resource';
interface DishSale {productId:string;name:string;quantity:number;totalCents:string}
interface Summary {todayCents:string;weekCents:string;monthCents:string;fiveStars:number;dineIn:number;takeaway:number;methods:{method:string;count:number;totalCents:string}[];bestSellers:DishSale[];topDishes?:Record<'day'|'week'|'month',DishSale|null>;note:string;generatedAt:string}
export default function AdminSummary({onUnauthorized}:{onUnauthorized:()=>void}){
 const {data,error,loading,refresh}=useAdminData<Summary>('/summary',onUnauthorized);
 return <section aria-label="Resumen de ventas">{error&&<p role="alert" className="admin-message">{error}</p>}{loading&&!data&&<p role="status">Consultando pagos confirmados…</p>}{data&&<>
 <div className="admin-sales-grid">{[
  {label:'Ventas del día',value:data.todayCents,Icon:Clock3,dish:data.topDishes?.day},
  {label:'Ventas de la semana',value:data.weekCents,Icon:CalendarDays,dish:data.topDishes?.week},
  {label:'Ventas del mes',value:data.monthCents,Icon:Banknote,dish:data.topDishes?.month},
 ].map(({label,value,Icon,dish})=><article className="admin-metric" key={label} aria-label={label}>
  <Icon size={22} strokeWidth={1.4} aria-hidden="true"/><span>{label}</span><strong>{billingMoney(value)}</strong><small>Pagos confirmados · demostración</small>
  <div className="admin-metric-leader">
   <span>Plato más vendido</span>
   {dish?<><b>{dish.name}</b><small>{dish.quantity} {dish.quantity===1?'porción vendida':'porciones vendidas'}</small></>:<small>Sin ventas de platos</small>}
  </div>
 </article>)}</div>
 <div className="admin-sales-grid secondary">{[{label:'Reseñas de 5 estrellas',value:data.fiveStars,Icon:Star},{label:'Pedidos para mesa',value:data.dineIn,Icon:UtensilsCrossed},{label:'Pedidos para llevar',value:data.takeaway,Icon:ShoppingBag}].map(({label,value,Icon})=><article className="admin-metric" key={label}><Icon size={21} strokeWidth={1.4}/><span>{label}</span><strong>{value}</strong><small>Este mes</small></article>)}</div>
 <div className="admin-summary-columns"><article className="admin-surface"><span className="eyebrow">LOS FAVORITOS DEL MES</span><h2>Más vendidos</h2>{data.bestSellers.length?<ol className="admin-ranking">{data.bestSellers.map((row,index)=><li key={row.productId+row.name}><b>{String(index+1).padStart(2,'0')}</b><span>{row.name}<small>{row.quantity} unidades vendidas</small></span><strong>{billingMoney(row.totalCents)}</strong></li>)}</ol>:<p>No hay pedidos pagados este mes.</p>}</article>
 <article className="admin-surface"><span className="eyebrow">CÓMO NOS ELIGEN PAGAR</span><h2>{data.methods[0]?paymentMethods([data.methods[0].method]):'Métodos de pago'}</h2><p>{data.methods[0]?'Método más utilizado este mes.':'Aún no hay pagos confirmados este mes.'}</p><ul className="admin-methods">{data.methods.map(row=><li key={row.method}><span>{paymentMethods([row.method])}<small>{row.count} pagos</small></span><strong>{billingMoney(row.totalCents)}</strong></li>)}</ul></article></div>
 <p className="admin-footnote">{data.note} Horario: Lima. Semana desde el lunes.</p></>}
 <button className="admin-subtle" onClick={refresh}>Actualizar resumen</button></section>;
}
