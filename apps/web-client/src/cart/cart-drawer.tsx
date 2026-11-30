import {useEffect,useState,type RefObject} from 'react';
import {Minus,Plus,RefreshCw,ShoppingBag,Trash2} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogTitle} from '@/components/ui/dialog';
import {ProductImage} from '@/components/product-image';
import {formatCents} from '@/lib/money';
import {CartFeedback,useCart} from './cart-context';
import {MAX_NOTES,MAX_QUANTITY,type Fulfillment} from './model';
import {useDining} from '@/dining/dining-context';
import {Checkout,OrderConfirmation} from '@/orders/checkout';
import type {Order} from '@/orders/api';
import './styles.css';
export function CartDrawer({open,onOpenChange,trigger}:{open:boolean;onOpenChange:(open:boolean)=>void;trigger:RefObject<HTMLElement|null>}){
 const cart=useCart(),{state:dining}=useDining();const {state,act,refresh}=cart;
 const [order,setOrder]=useState<Order|null>(null);
 useEffect(()=>{if(state.items.length>0)setOrder(null);},[state.items.length]);
 useEffect(()=>{if(open)void refresh();},[open,refresh]);
 const unverified=state.items.some(item=>item.verification!=='checked'),unavailable=state.items.some(item=>!item.available);
 return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="cart-drawer" onCloseAutoFocus={event=>{event.preventDefault();trigger.current?.focus({preventScroll:true});}}>
  <header className="cart-header"><span className="eyebrow">Saborfusión Restaurant</span><DialogTitle>Mi pedido<span>.</span></DialogTitle><DialogDescription>{cart.count} {cart.count===1?'producto':'productos'}</DialogDescription></header>
  <div className="cart-scroll"><div className="sr-only"><CartFeedback/></div>{order&&<OrderConfirmation order={order}/>}
   {cart.storageIssue&&<p role="alert" className="cart-notice">No se pudo guardar el carrito en este dispositivo.</p>}
   {!state.items.length?<div className="cart-empty"><ShoppingBag size={40} strokeWidth={1}/><h3>Tu pedido empieza aquí</h3><p>Elige tus platos favoritos de la carta.</p><Button onClick={()=>onOpenChange(false)}>Explorar la carta</Button></div>:<>
    {unverified&&<p role="status" className="cart-notice">{cart.checking?'Comprobando disponibilidad…':'Actualiza la carta para verificar tus platos.'}</p>}
    {state.notices.length>0&&<section className="cart-notice" aria-label="Cambios en la carta"><ul>{state.notices.map(message=><li key={message}>{message}</li>)}</ul><Button variant="ghost" size="small" onClick={()=>act({type:'dismiss-notices'})}>Entendido</Button></section>}
    <fieldset disabled={cart.locked} className="cart-lines">{state.items.map(item=><section key={item.productId} className={'cart-line'+(!item.available?' cart-line-unavailable':'')} aria-label={'Producto '+item.name}>
     <div className="cart-thumbnail"><ProductImage src={item.imageUrl??null} name={item.name}/></div>
     <div className="cart-line-info"><h3>{item.name}</h3><strong>{formatCents(item.unitPriceCents*item.quantity)}</strong>{!item.available&&<small>No disponible · excluido del total</small>}{item.verification==='unverified'&&<small>No se pudo verificar con el menú</small>}</div>
     <div className="cart-item-actions"><Button variant="ghost" size="icon" aria-label={'Eliminar '+item.name} onClick={()=>act({type:'remove',id:item.productId})}><Trash2 size={14}/></Button><div className="quantity-control" role="group" aria-label={'Cantidad de '+item.name}><Button variant="ghost" size="icon" aria-label={'Disminuir cantidad de '+item.name} onClick={()=>act({type:'quantity',id:item.productId,delta:-1})}><Minus size={12}/></Button><span aria-label={item.quantity+' unidades de '+item.name}>{item.quantity}</span><Button variant="ghost" size="icon" disabled={!item.available||item.verification!=='checked'||item.quantity>=MAX_QUANTITY||cart.checking} aria-label={'Aumentar cantidad de '+item.name} onClick={()=>act({type:'quantity',id:item.productId,delta:1})}><Plus size={12}/></Button></div></div>
    </section>)}</fieldset>
    <div className="cart-utilities"><Button variant="ghost" size="small" disabled={cart.checking} onClick={()=>void refresh()}><RefreshCw size={13}/>Actualizar carta</Button><Button variant="ghost" size="small" disabled={cart.locked} onClick={()=>act({type:'clear'})}><Trash2 size={13}/>Vaciar carrito</Button></div>
    <fieldset className="cart-notes" disabled={cart.locked}><legend>Indicaciones</legend>{state.items.map(item=><label key={item.productId} htmlFor={'notes-'+item.productId}><span>{item.name}</span><span className="sr-only">Observaciones para {item.name}</span><textarea id={'notes-'+item.productId} aria-label={'Observaciones para '+item.name} value={item.notes} maxLength={MAX_NOTES} rows={2} placeholder="Sin cebolla, poco picante…" onChange={event=>act({type:'notes',id:item.productId,notes:event.target.value})}/></label>)}</fieldset>
    <fieldset disabled={cart.locked} className="fulfillment"><legend>¿Dónde lo disfrutarás?</legend>{([['dine-in','Para consumir en mesa'],['takeaway','Para llevar']] as [Fulfillment,string][]).map(([value,label])=><label key={value}><input type="radio" name="fulfillment" value={value} checked={state.fulfillment===value} disabled={value==='takeaway'&&Boolean(dining.context)} onChange={()=>act({type:'fulfillment',value})}/><span>{label}</span></label>)}{dining.context&&<small>Para llevar desde una mesa, consulta al personal.</small>}</fieldset>
   </>}
   {(state.items.length>0||cart.locked)&&<Checkout onSuccess={setOrder}/>}
  </div>
  {(state.items.length>0||cart.locked)&&<footer className="cart-footer"><div className="cart-total"><span>Total</span><strong>{formatCents(cart.total)}</strong></div>{(unverified||unavailable)&&<small>{unavailable?'Solo productos disponibles':'Pendiente de verificar'}</small>}</footer>}
 </DialogContent></Dialog>;
}
