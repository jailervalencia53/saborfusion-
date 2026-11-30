import {Banknote,CalendarDays,Clock3,ShoppingBag,Star,UtensilsCrossed} from 'lucide-react';
import {billingMoney} from '@/billing/api';
import {paymentMethods} from '@/cashier/model';
import {useAdminData} from './resource';
interface Summary {todayCents:string;weekCents:string;monthCents:string;fiveStars:number;dineIn:number;takeaway:number;methods:{method:string;count:number;totalCents:string}[];bestSellers:{productId:string;name:string;quantity:number;totalCents:string}[];note:string;generatedAt:string}
export default function AdminSummary({onUnauthorized}:{onUnauthorized:()=>void}){
 const {data,error,loading,refresh}=useAdminData<Summary>('/summary',onUnauthorized);
 return <section aria-label="Resumen de ventas">{error&&<p role="alert" className="admin-message">{error}</p>}{loading&&!data&&<p role="status">Consultando pagos confirmados…</p>}{data&&<>
 <div className="admin-sales-grid">{[{label:'Ventas del día',value:data.todayCents,Icon:Clock3},{label:'Ventas de la semana',value:data.weekCents,Icon:CalendarDays},{label:'Ventas del mes',value:data.monthCents,Icon:Banknote}].map(({label,value,Icon})=><article className="admin-metric" key={label}><Icon size={22} strokeWidth={1.4}/><span>{label}</span><strong>{billingMoney(value)}</strong><small>Pagos confirmados · demostración</small></article>)}</div>
 <div className="admin-sales-grid secondary">{[{label:'Reseñas de 5 estrellas',value:data.fiveStars,Icon:Star},{label:'Pedidos para mesa',value:data.dineIn,Icon:UtensilsCrossed},{label:'Pedidos para llevar',value:data.takeaway,Icon:ShoppingBag}].map(({label,value,Icon})=><article className="admin-metric" key={label}><Icon size={21} strokeWidth={1.4}/><span>{label}</span><strong>{value}</strong><small>Este mes</small></article>)}</div>
 <div className="admin-summary-columns"><article className="admin-surface"><span className="eyebrow">LOS FAVORITOS DEL MES</span><h2>Más vendidos</h2>{data.bestSellers.length?<ol className="admin-ranking">{data.bestSellers.map((row,index)=><li key={row.productId+row.name}><b>{String(index+1).padStart(2,'0')}</b><span>{row.name}<small>{row.quantity} unidades vendidas</small></span><strong>{billingMoney(row.totalCents)}</strong></li>)}</ol>:<p>No hay pedidos pagados este mes.</p>}</article>
 <article className="admin-surface"><span className="eyebrow">CÓMO NOS ELIGEN PAGAR</span><h2>{data.methods[0]?paymentMethods([data.methods[0].method]):'Métodos de pago'}</h2><p>{data.methods[0]?'Método más utilizado este mes.':'Aún no hay pagos confirmados este mes.'}</p><ul className="admin-methods">{data.methods.map(row=><li key={row.method}><span>{paymentMethods([row.method])}<small>{row.count} pagos</small></span><strong>{billingMoney(row.totalCents)}</strong></li>)}</ul></article></div>
 <p className="admin-footnote">{data.note} Horario: Lima. Semana desde el lunes.</p></>}
 <button className="admin-subtle" onClick={refresh}>Actualizar resumen</button></section>;
}
