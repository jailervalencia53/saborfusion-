import { useCallback, useEffect, useRef, useState } from 'react';
import { CakeSlice, ChefHat, Clock3, Fish, Flower2, Search, ShoppingBag, Soup, Sparkles, Utensils, Wine, X } from 'lucide-react';
import { getCategories, getProducts, type MenuQuery } from '@/lib/api';
import { useResource } from '@/hooks/use-resource';
import { ProductCard } from '@/components/product-card';
import { ProductDetail } from '@/components/product-detail';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { CartFeedback, CartProvider, useCart } from '@/cart/cart-context';
import { CartDrawer } from '@/cart/cart-drawer';
import { DiningProvider, useDining } from '@/dining/dining-context';
import { TableBanner } from '@/dining/table-banner';
import { TableAdmin } from '@/dining/table-admin';

function CategoryIcon({ name }: { name: string }) {
  const key = name.toLocaleLowerCase('es');
  const Icon = key.includes('entrada') ? Soup : key.includes('postre') ? CakeSlice : key.includes('mar') || key.includes('costa') ? Fish : key.includes('bebida') ? Wine : Utensils;
  return <Icon size={19} strokeWidth={1.5} aria-hidden="true" />;
}

function MenuApp() {
  const cart = useCart();
  const { state: dining } = useDining();
  const diningNumber = dining.context?.table.number;
  const cartAct = cart.act;
  useEffect(() => { if (diningNumber !== undefined) cartAct({ type: 'fulfillment', value: 'dine-in' }); }, [diningNumber, cartAct]);
  const categories = useResource(getCategories);
  const [query, setQuery] = useState<MenuQuery>({ page: 1, q: '', categoryId: '' });
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(value => value.q === search.trim() ? value : { ...value, q: search.trim(), page: 1 }), 300);
    return () => window.clearTimeout(timer);
  }, [search]);
  const loadProducts = useCallback((signal: AbortSignal) => getProducts(query, signal), [query]);
  const products = useResource(loadProducts);
  const { refresh } = cart;
  useEffect(() => { if (products.data) void refresh(); }, [products.data, refresh]);
  const [selected, setSelected] = useState<string | null>(null);
  const [feature, setFeature] = useState<'assistant' | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const cartTrigger = useRef<HTMLElement | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const currentCategory = categories.data?.find(category => category.id === query.categoryId);
  const selectedProduct = products.data?.data.find(product => product.id === selected);
  const selectedCategory = categories.data?.find(category => category.id === selectedProduct?.categoryId);
  const meta = products.data?.meta;
  const filtered = Boolean(query.q || query.categoryId);

  function clearFilters() { setSearch(''); setQuery({ q: '', categoryId: '', page: 1 }); }
  function openFeature(value: 'assistant', element: HTMLElement) { trigger.current = element; setFeature(value); }

  return <>
    <a href="#carta" className="skip-link">Saltar a la carta</a>
    <header className="site-header">
      <div className="header-inner container">
        <a href="#inicio" className="brand" aria-label="Saborfusión Restaurant, inicio"><span>Saborfusión<Flower2 aria-hidden="true" /></span><small>Restaurant</small></a>
        <nav aria-label="Navegación principal"><a href="#carta" className="nav-link">Nuestra carta</a><a href="#esencia" className="nav-link nav-secondary">Nuestra esencia</a></nav>
        <Button variant="outline" className="cart-trigger" onClick={event => { cartTrigger.current = event.currentTarget; setCartOpen(true); }} aria-label={`Abrir carrito, ${cart.count} ${cart.count === 1 ? 'producto' : 'productos'}`}><ShoppingBag size={18} aria-hidden="true" /><span>Mi selección</span><b className="cart-badge" aria-hidden="true">{cart.count}</b></Button>
      </div>
    </header>

    <main id="inicio">
      <TableBanner />
      <section className="hero container" aria-labelledby="hero-title">
        <div className="hero-copy">
          <span className="eyebrow hero-eyebrow"><span className="tiny-line" /> Cocina peruana, con alma</span>
          <h1 id="hero-title">El sabor de{' '}<br />nuestras <em>raíces.</em></h1>
          <p>Una carta para descubrir, una mesa para compartir. Déjate llevar por los sabores del Perú.</p>
          <Button asChild className="hero-cta"><a href="#carta">Descubrir la carta</a></Button>
          <div className="hero-signature"><Flower2 size={23} strokeWidth={1} aria-hidden="true" /><span>Tradición que se disfruta.</span></div>
        </div>
        <figure className="hero-photo"><img src="/images/hero-dining.jpg" alt="Una mesa compartida y un plato cuidadosamente presentado en un ambiente cálido" fetchPriority="high" /><figcaption>El arte de compartir la mesa · Imagen ambiental</figcaption><div className="hero-seal" aria-hidden="true">Sabor<br /><i>que reúne</i></div></figure>
      </section>

      <div className="intro-line container"><span><Utensils size={17} aria-hidden="true" /> Sabores con historia</span><Flower2 size={15} aria-hidden="true" /><span>El gusto de compartir</span><Flower2 size={15} aria-hidden="true" /><span><Clock3 size={17} aria-hidden="true" /> A tu ritmo, a tu gusto</span></div>

      <section id="carta" className="menu-section container" aria-labelledby="menu-title">
        <div className="menu-heading"><div><span className="eyebrow">Hecho para disfrutarse</span><h2 id="menu-title">Nuestra carta<span>.</span></h2></div><p>Encuentra ese plato<br /><em>que te hace volver.</em></p></div>

        <div className="menu-controls">
          <div className="category-nav" role="group" aria-label="Filtrar por categoría">
            <button className={'category-tab' + (!query.categoryId ? ' is-selected' : '')} aria-pressed={!query.categoryId} onClick={() => setQuery(value => ({ ...value, categoryId: '', page: 1 }))}><Utensils size={19} strokeWidth={1.5} aria-hidden="true" />Toda la carta</button>
            {categories.data?.map(category => <button key={category.id} className={'category-tab' + (query.categoryId === category.id ? ' is-selected' : '')} aria-pressed={query.categoryId === category.id} onClick={() => setQuery(value => ({ ...value, categoryId: category.id, page: 1 }))}><CategoryIcon name={category.name} />{category.name}</button>)}
            {categories.loading && <span role="status" className="category-loading">Cargando categorías…</span>}
          </div>
          <form className="search-form" role="search" onSubmit={event => { event.preventDefault(); setQuery(value => ({ ...value, q: search.trim(), page: 1 })); }}>
            <Search size={18} aria-hidden="true" /><label className="sr-only" htmlFor="menu-search">Buscar platos por nombre</label>
            <Input id="menu-search" type="search" placeholder="¿Qué te provoca hoy?" value={search} onChange={event => setSearch(event.target.value)} maxLength={100} autoComplete="off" />
          </form>
        </div>
        {categories.error && <div role="alert" className="inline-error"><span>No pudimos cargar las categorías.</span><Button variant="ghost" size="small" onClick={categories.retry}>Reintentar categorías</Button></div>}

        <div className="results-bar"><p aria-live="polite" aria-atomic="true">{products.loading ? 'Preparando nuestra carta…' : products.error ? 'La carta está tomando una pausa' : `${meta?.total ?? 0} ${(meta?.total ?? 0) === 1 ? 'plato para descubrir' : 'platos para descubrir'}${currentCategory ? ' · ' + currentCategory.name : ''}${query.q ? ' · “' + query.q + '”' : ''}`}</p>{filtered && <Button variant="ghost" size="small" onClick={clearFilters}><X size={14} aria-hidden="true" />Limpiar filtros</Button>}</div>

        <div aria-busy={products.loading} aria-label="Productos de la carta">
          {products.loading && <div className="product-grid" data-testid="menu-loading">{Array.from({ length: 6 }, (_, index) => <div className="skeleton-card" key={index}><Skeleton className="skeleton-image" /><div><Skeleton className="skeleton-title" /><Skeleton className="skeleton-text" /><Skeleton className="skeleton-text short" /></div></div>)}</div>}
          {products.error && <div className="empty-state" role="alert"><Soup size={38} strokeWidth={1} aria-hidden="true" /><h3>No pudimos servir la carta</h3><p>{products.error}</p><Button onClick={products.retry}>Volver a intentar</Button></div>}
          {!products.loading && !products.error && products.data?.data.length === 0 && <div className="empty-state"><Search size={34} strokeWidth={1} aria-hidden="true" /><h3>Un nuevo antojo por descubrir</h3><p>No encontramos platos con estos filtros. Prueba con otro nombre o explora toda la carta.</p><Button variant="outline" onClick={clearFilters}>Ver toda la carta</Button></div>}
          {!products.loading && products.data && products.data.data.length > 0 && <div className="product-grid">{products.data.data.map(product => <ProductCard key={product.id} product={product} category={categories.data?.find(category => category.id === product.categoryId)} onOpen={(id, element) => { trigger.current = element; setSelected(id); }} />)}</div>}
        </div>

        {meta && meta.totalPages > 1 && <nav className="pagination" aria-label="Paginación de platos"><Button variant="outline" size="small" disabled={meta.page <= 1} onClick={() => setQuery(value => ({ ...value, page: value.page - 1 }))}>Anterior</Button><span aria-live="polite">Página {meta.page} de {meta.totalPages}</span><Button variant="outline" size="small" disabled={meta.page >= meta.totalPages} onClick={() => setQuery(value => ({ ...value, page: value.page + 1 }))}>Siguiente</Button></nav>}
        <p className="menu-footnote">Precios en soles (PEN). Los tiempos de preparación son aproximados e ilustrativos.</p>
      </section>

      <section id="esencia" className="essence-section container" aria-labelledby="essence-title"><Flower2 size={40} strokeWidth={1} aria-hidden="true" /><span className="eyebrow">Nuestra esencia</span><h2 id="essence-title">Hay sabores que se recuerdan.<br /><em>Y mesas que nos reúnen.</em></h2><p>En Saborfusión, la carta es una invitación a disfrutar la riqueza de la cocina peruana, un plato a la vez.</p><div className="coming-features"><span><ShoppingBag size={16} aria-hidden="true" />Tu selección, en un solo lugar</span><span><Sparkles size={16} aria-hidden="true" />Un asistente para descubrir sabores</span></div><small>Cocina y asistente IA · Próximamente</small></section>
    </main>

    <footer className="site-footer container"><div className="footer-brand">Saborfusión <span>Restaurant</span></div><p>El Perú se disfruta a la mesa.</p><a href="#carta">Volver a la carta</a></footer>
    <Button className="assistant-trigger" onClick={event => openFeature('assistant', event.currentTarget)} aria-label="Asistente IA, próximamente"><Sparkles size={19} aria-hidden="true" /><span>Tu asistente<small>Próximamente</small></span></Button>

    <Dialog open={selected !== null} onOpenChange={open => { if (!open) setSelected(null); }}><DialogContent className="product-dialog" onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus(); }}>{selected && <ProductDetail id={selected} categoryName={selectedCategory?.name} />}</DialogContent></Dialog>
    <Dialog open={feature !== null} onOpenChange={open => { if (!open) setFeature(null); }}><DialogContent className="feature-dialog" onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus(); }}><div className="feature-icon"><ChefHat size={35} strokeWidth={1} aria-hidden="true" /></div><span className="eyebrow">Próximamente</span><DialogTitle>Un nuevo sabor de compañía.</DialogTitle><DialogDescription>El asistente IA estará disponible en una próxima etapa. Todavía no recibe consultas ni genera recomendaciones.</DialogDescription><p className="feature-note">Seguimos preparando la experiencia Saborfusión.</p></DialogContent></Dialog>
    <CartDrawer open={cartOpen} onOpenChange={setCartOpen} trigger={cartTrigger} />
    {!cartOpen && selected === null && feature === null && (cart.state.announcement.text || cart.storageIssue) && <div className="cart-toast"><CartFeedback />{cart.storageIssue && <p role="alert">No se pudo guardar el carrito en este navegador; se conserva solo en esta pestaña.</p>}</div>}
  </>;
}

export default function App() { return window.location.pathname === '/admin/tables' ? <TableAdmin /> : <DiningProvider><CartProvider><MenuApp /></CartProvider></DiningProvider>; }
