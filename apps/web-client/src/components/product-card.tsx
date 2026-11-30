import { ArrowUpRight, Clock3, Plus } from 'lucide-react';
import type { Category, Product } from '@/lib/api';
import { formatPrice } from '@/lib/api';
import { ProductImage } from './product-image';
import { Button } from './ui/button';
import { useCart } from '@/cart/cart-context';

export function ProductCard({ product, category, onOpen }: { product: Product; category?: Category; onOpen: (id: string, trigger: HTMLElement) => void }) {
  const cart = useCart();
  const adding = cart.addingIds.includes(product.id);
  return <article className="product-card">
    <div className="product-visual">
      <ProductImage src={product.imageUrl} name={product.name} />
      <span className="availability">{product.available ? 'Disponible' : product.stockQuantity === 0 ? 'Agotado' : 'No disponible'}</span>
      <div className="product-caption"><span className="category-label">{category?.name || 'Nuestra cocina'}</span><h3>{product.name}</h3></div>
    </div>
    <div className="product-body">
      <p className="product-description">{product.description}</p>
      <div className="product-meta"><strong>{formatPrice(product.price)}</strong><span><Clock3 size={15} aria-hidden="true" /> {product.preparationMinutes} min aprox.</span></div>
      <div className="product-actions"><Button variant="ghost" className="product-action" aria-label={`Ver detalle de ${product.name}`} onClick={event => onOpen(product.id, event.currentTarget)}><span className="product-action-label">Ver detalle</span><ArrowUpRight size={17} aria-hidden="true" /></Button>
      <Button className="card-add" disabled={!product.available || adding} aria-busy={adding} aria-label={`Agregar ${product.name} al carrito`} onClick={() => void cart.add(product)}><Plus size={16} aria-hidden="true" /><span>{adding ? 'Verificando…' : product.available ? 'Agregar' : product.stockQuantity === 0 ? 'Agotado' : 'No disponible'}</span></Button>
      </div>
    </div>
  </article>;
}
