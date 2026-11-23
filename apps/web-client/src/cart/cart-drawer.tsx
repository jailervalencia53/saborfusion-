import { useEffect, useState, type RefObject } from 'react';
import { Minus, Plus, RefreshCw, ShoppingBag, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { formatCents } from '@/lib/money';
import { CartFeedback, useCart } from './cart-context';
import { MAX_NOTES, MAX_QUANTITY, type Fulfillment } from './model';
import { useDining } from '@/dining/dining-context';
import { Checkout, OrderConfirmation } from '@/orders/checkout';
import type { Order } from '@/orders/api';

export function CartDrawer({ open, onOpenChange, trigger }: { open: boolean; onOpenChange: (open: boolean) => void; trigger: RefObject<HTMLElement | null> }) {
  const cart = useCart();
  const [order,setOrder]=useState<Order|null>(null);
  const { state: dining } = useDining();
  const { state, act, refresh } = cart;
  useEffect(() => { if (open) void refresh(); }, [open, refresh]);
  const unverified = state.items.some(item => item.verification !== 'checked');
  const unavailable = state.items.some(item => !item.available);

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="cart-drawer" onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus({ preventScroll: true }); }}>
      <header className="cart-header"><span className="eyebrow">El gusto de compartir</span><DialogTitle>Mi selección<span>.</span></DialogTitle><DialogDescription>Tu carrito temporal · {cart.count} {cart.count === 1 ? 'unidad' : 'unidades'}</DialogDescription></header>
      <div className="cart-scroll">
        <CartFeedback />
        {order&&<OrderConfirmation order={order}/>}
        {cart.storageIssue && <p role="alert" className="cart-notice">No se pudo guardar en este navegador. La selección se conserva solo en esta pestaña mientras permanezca abierta.</p>}
        {state.items.length === 0 ? <div className="cart-empty"><ShoppingBag size={48} strokeWidth={1} aria-hidden="true" /><h3>Una mesa por descubrir</h3><p>Elige tus platos favoritos de la carta para empezar tu selección.</p><Button onClick={() => onOpenChange(false)}>Explorar la carta</Button></div> : <>
          <div className="cart-review"><Button variant="ghost" size="small" disabled={cart.checking} onClick={() => void refresh()}><RefreshCw size={15} className={cart.checking ? 'is-checking' : ''} aria-hidden="true" />{cart.checking ? 'Revisando carta…' : 'Actualizar precios y disponibilidad'}</Button></div>
          {unverified && <p className="cart-notice" role="status">{cart.checking ? 'Verificando los platos con la carta actual…' : 'Hay platos sin verificar. Los precios son referenciales; vuelve a consultar la carta antes de añadir unidades.'}</p>}
          {state.notices.length > 0 && <section className="cart-notice" aria-label="Cambios en la carta"><h3>Cambios en tu selección</h3><ul>{state.notices.map(message => <li key={message}>{message}</li>)}</ul><Button variant="ghost" size="small" onClick={() => act({ type: 'dismiss-notices' })}>Entendido</Button></section>}
          <fieldset disabled={cart.locked} className="cart-lines">{state.items.map(item => <section className={'cart-line' + (!item.available ? ' cart-line-unavailable' : '')} key={item.productId} aria-label={`Producto ${item.name}`}>
            <div className="cart-line-title"><h3>{item.name}</h3><Button variant="ghost" size="icon" aria-label={`Eliminar ${item.name}`} onClick={() => act({ type: 'remove', id: item.productId })}><Trash2 size={17} aria-hidden="true" /></Button></div>
            <p className="cart-unit-price">{formatCents(item.unitPriceCents)} por unidad</p>
            {!item.available && <p className="cart-unavailable-label">No disponible · excluido del total</p>}
            {item.verification !== 'checked' && <p className="cart-verification">{item.verification === 'pending' ? 'Pendiente de verificar' : 'No se pudo verificar con el menú'}</p>}
            <div className="cart-line-controls"><div className="quantity-control" role="group" aria-label={`Cantidad de ${item.name}`}><Button variant="ghost" size="icon" aria-label={`Disminuir cantidad de ${item.name}`} onClick={() => act({ type: 'quantity', id: item.productId, delta: -1 })}><Minus size={16} aria-hidden="true" /></Button><span aria-label={`${item.quantity} unidades de ${item.name}`}>{item.quantity}</span><Button variant="ghost" size="icon" disabled={!item.available || item.verification !== 'checked' || item.quantity >= MAX_QUANTITY || cart.checking} aria-label={`Aumentar cantidad de ${item.name}`} onClick={() => act({ type: 'quantity', id: item.productId, delta: 1 })}><Plus size={16} aria-hidden="true" /></Button></div><div className="cart-subtotal"><small>Subtotal{!item.available ? ' excluido' : ''}</small><strong>{formatCents(item.unitPriceCents * item.quantity)}</strong></div></div>
            <label className="notes-label" htmlFor={`notes-${item.productId}`}>Observaciones para {item.name}</label><textarea id={`notes-${item.productId}`} value={item.notes} maxLength={MAX_NOTES} rows={2} placeholder="Sin cebolla, poco picante, sin sal…" onChange={event => act({ type: 'notes', id: item.productId, notes: event.target.value })} onBlur={() => act({ type: 'announce', text: `Observaciones de ${item.name} guardadas en tu selección.` })} /><p className="notes-help">{item.notes.length}/{MAX_NOTES} · Se guardan en este dispositivo.</p>
          </section>)}</fieldset>
          <fieldset disabled={cart.locked} className="fulfillment"><legend>¿Cómo lo prefieres?</legend>{([['dine-in', 'Para consumir en mesa'], ['takeaway', 'Para llevar']] as [Fulfillment, string][]).map(([value, label]) => <label key={value}><input type="radio" name="fulfillment" value={value} checked={state.fulfillment === value} disabled={value === 'takeaway' && Boolean(dining.context)} onChange={() => act({ type: 'fulfillment', value })} /><span>{label}</span></label>)}<p>{dining.context ? `Mesa ${dining.context.table.label} identificada por QR. Para cambiar a llevar, explora la carta sin mesa.` : 'Abre el QR del restaurante para identificar una mesa. No se admite asignación manual.'}</p></fieldset>
          <Button variant="ghost" className="clear-cart" disabled={cart.locked} onClick={() => act({ type: 'clear' })}><Trash2 size={16} aria-hidden="true" />Vaciar carrito</Button>
        </>}
        {(state.items.length>0||cart.locked)&&<Checkout onSuccess={setOrder}/>}
      </div>
      {(state.items.length > 0 || cart.locked) && <footer className="cart-footer"><div className="cart-total"><div><span>Total referencial</span><small>{unavailable ? 'Solo productos disponibles' : unverified ? 'Pendiente de verificar' : 'Precios en soles · PEN'}</small></div><strong>{formatCents(cart.total)}</strong></div></footer>}
    </DialogContent>
  </Dialog>;
}
