import { RatingBadge } from '@/feedback/reviews';
import { useCallback, useEffect } from 'react';
import { Clock3, Utensils } from 'lucide-react';
import { getProduct, formatPrice } from '@/lib/api';
import { useResource } from '@/hooks/use-resource';
import { DialogDescription, DialogTitle } from './ui/dialog';
import { Button } from './ui/button';
import { Skeleton } from './ui/skeleton';
import { ProductImage } from './product-image';
import { CartFeedback, useCart } from '@/cart/cart-context';

export function ProductDetail({ id, categoryName }: { id: string; categoryName?: string }) {
  const cart = useCart();
  const load = useCallback((signal: AbortSignal) => getProduct(id, signal), [id]);
  const resource = useResource(load, 15000);
  const product = resource.data;
  const { refresh } = cart;
  useEffect(() => { if (product || resource.error) void refresh(); }, [product, resource.error, refresh]);
  if (!product) return <div className="detail-status">
    <span className="eyebrow">Nuestra carta</span>
    <DialogTitle>Detalle del plato</DialogTitle>
    <DialogDescription>{resource.error || 'Consultando los detalles de este plato…'}</DialogDescription>
    {resource.loading ? <Skeleton className="detail-skeleton" /> : <Button onClick={resource.retry}>Volver a intentar</Button>}
  </div>;
  return <div className="detail-layout">
    <ProductImage src={product.imageUrl} name={product.name} large />
    <div className="detail-body">
      <span className="eyebrow">{categoryName || 'Nuestra cocina'}</span>
      <DialogTitle>{product.name}</DialogTitle><RatingBadge id={product.id} showIcon={false}/>
      <DialogDescription>{product.description}</DialogDescription>
      <div className="detail-facts"><span><Clock3 size={18} aria-hidden="true" /> {product.preparationMinutes} min aprox.</span><span><Utensils size={18} aria-hidden="true" /> {product.available ? 'Disponible' : product.stockQuantity === 0 ? 'Agotado' : 'No disponible'}</span></div>
      <div className="detail-price"><strong>{formatPrice(product.price)}</strong><span>Precio en soles · PEN</span></div>
      <Button disabled={!product.available || cart.addingIds.includes(product.id)} className="detail-add" onClick={() => void cart.add(product)}>{cart.addingIds.includes(product.id) ? 'Verificando…' : product.available ? 'Agregar al carrito' : product.stockQuantity === 0 ? 'Agotado' : 'No disponible'}</Button>
      <CartFeedback />
      <p className="detail-disclaimer">Tu selección se guarda temporalmente en este navegador. El pedido se envía a cocina después de confirmar su pago.</p>
    </div>
  </div>;
}
