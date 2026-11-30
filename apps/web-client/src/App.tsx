import { RatingsProvider } from '@/feedback/reviews';
import { AttentionButton } from '@/feedback/attention';
import { CustomerAccount } from '@/accounts/account';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, CakeSlice, Fish, Flower2, Search, ShoppingBag, Soup, Sparkles, Utensils, Wine, X,ReceiptText } from 'lucide-react';
import { getCategories, getProducts, type MenuQuery } from '@/lib/api';
import { useResource } from '@/hooks/use-resource';
import { ProductCard } from '@/components/product-card';
import { ProductDetail } from '@/components/product-detail';
import { HeroFilm } from '@/components/hero-film';
import { RestaurantBrand } from '@/components/restaurant-brand';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { CartFeedback, CartProvider, useCart } from '@/cart/cart-context';
import { CartDrawer } from '@/cart/cart-drawer';
import { DiningProvider, useDining } from '@/dining/dining-context';
import { TableBanner } from '@/dining/table-banner';
import { MyOrders } from '@/tracking/my-orders';
const GastronomicAssistant=lazy(()=>import('@/assistant/gastronomic-assistant'));
const PersonalPortal=lazy(()=>import('@/personal/personal-portal'));

function CategoryIcon({ name }: { name: string }) {
  const key = name.toLocaleLowerCase('es');
  const Icon = key.includes('entrada') ? Soup : key.includes('postre') ? CakeSlice : key.includes('mar') || key.includes('costa') ? Fish : key.includes('bebida') ? Wine : Utensils;
  return <Icon size={19} strokeWidth={1.5} aria-hidden="true" />;
}

function MenuApp() {
  useEffect(()=>{document.documentElement.classList.add('menu-theme');return()=>document.documentElement.classList.remove('menu-theme');},[]);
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
  const products = useResource(loadProducts, 15000);
  const resultsRef = useRef<HTMLDivElement>(null);
  const paginationRequest = useRef<MenuQuery | null>(null);
  useEffect(() => {
    const requested = paginationRequest.current;
    if (!requested) return;
    if (requested.q !== query.q || requested.categoryId !== query.categoryId) { paginationRequest.current = null; return; }
    if (query.page !== requested.page || products.loading || (!products.error && products.data?.meta.page !== requested.page)) return;
    paginationRequest.current = null;
    resultsRef.current?.focus({ preventScroll: true });
    resultsRef.current?.scrollIntoView({
      block: 'start',
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }, [query, products.loading, products.data, products.error]);
  function changePage(page: number) {
    const nextQuery = { ...query, page };
    paginationRequest.current = nextQuery;
    setQuery(nextQuery);
  }
  useEffect(()=>{
    const update=()=>{categories.retry();products.retry();};
    const visible=()=>{if(document.visibilityState==='visible')update();};
    window.addEventListener('focus',update);window.addEventListener('online',update);document.addEventListener('visibilitychange',visible);
    return()=>{window.removeEventListener('focus',update);window.removeEventListener('online',update);document.removeEventListener('visibilitychange',visible);};
  },[categories.retry,products.retry]);
  const { refresh } = cart;
  useEffect(() => { if (products.data) void refresh(); }, [products.data, refresh]);
  const [selected, setSelected] = useState<string | null>(null);
  const [assistantOpen,setAssistantOpen]=useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [ordersOpen,setOrdersOpen]=useState(false);const ordersTrigger=useRef<HTMLButtonElement|null>(null);
  useEffect(()=>{const open=()=>{setCartOpen(false);setOrdersOpen(false);};window.addEventListener('saborfusion:account',open);return()=>window.removeEventListener('saborfusion:account',open);},[]);
  useEffect(()=>{const open=()=>{setCartOpen(false);setOrdersOpen(true);};window.addEventListener('saborfusion:my-orders',open);return()=>window.removeEventListener('saborfusion:my-orders',open);},[]);
  const cartTrigger = useRef<HTMLElement | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const currentCategory = categories.data?.find(category => category.id === query.categoryId);
  const selectedProduct = products.data?.data.find(product => product.id === selected);
  const selectedCategory = categories.data?.find(category => category.id === selectedProduct?.categoryId);
  const meta = products.data?.meta;
  const filtered = Boolean(query.q || query.categoryId);

  function clearFilters() { setSearch(''); setQuery({ q: '', categoryId: '', page: 1 }); }


  return <RatingsProvider ids={products.data?.data.map(p=>p.id)??[]}>
    <a href="#carta" className="skip-link">Saltar a la carta</a>
    <header className="site-header">
      <div className="header-inner container">
        <div className="header-identity"><a href="#inicio" className="brand" aria-label="Saborfusión Restaurant, inicio"><RestaurantBrand/></a><TableBanner/></div>
        <AttentionButton/><CustomerAccount/><Button variant="ghost" className="orders-trigger" ref={ordersTrigger} aria-label="Mis pedidos" onClick={()=>setOrdersOpen(true)}><ReceiptText size={18} aria-hidden="true"/><span>Mis pedidos</span></Button>
      </div>
    </header>

    <main id="inicio">
      <section className="hero" aria-labelledby="hero-title">
        <HeroFilm/>
        <div className="hero-copy container">
          <span className="hero-eyebrow">CULTURA GASTRONÓMICA • ESPÍRITU FUSIÓN</span>
          <h1 id="hero-title">Un viaje de sabores <em>en cada plato</em></h1>
          <p>No solo servimos comida, creamos encuentros inesperados entre la tradición criolla y los sabores del mundo</p>
          <Button asChild className="hero-cta"><a href="#carta"><span>CONOCE LA CARTA</span><span className="hero-cta-arrow"><ArrowDown size={18} aria-hidden="true" /></span></a></Button>
        </div>
        <div className="hero-signature container"><span>PASIÓN POR EL DETALLE</span><span aria-hidden="true">—</span><span>FUSIÓN AUTÉNTICA</span></div>
      </section>

      <section id="carta" className="menu-section container" aria-labelledby="menu-title">
        <div className="menu-heading"><span className="eyebrow">De nuestra cocina, para tu mesa</span><h2 id="menu-title">Nuestra carta<span>.</span></h2><p>Una selección para descubrir, disfrutar y compartir.</p></div>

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

        <div ref={resultsRef} tabIndex={-1} role="region" aria-busy={products.loading} aria-label="Productos de la carta">
          {products.loading && <div className="product-grid" data-testid="menu-loading">{Array.from({ length: 8 }, (_, index) => <div className="skeleton-card" key={index}><Skeleton className="skeleton-image" /><div><Skeleton className="skeleton-title" /><Skeleton className="skeleton-text" /><Skeleton className="skeleton-text short" /></div></div>)}</div>}
          {products.error && <div className="empty-state" role="alert"><Soup size={38} strokeWidth={1} aria-hidden="true" /><h3>No pudimos servir la carta</h3><p>{products.error}</p><Button onClick={products.retry}>Volver a intentar</Button></div>}
          {!products.loading && !products.error && products.data?.data.length === 0 && <div className="empty-state"><Search size={34} strokeWidth={1} aria-hidden="true" /><h3>Un nuevo antojo por descubrir</h3><p>No encontramos platos con estos filtros. Prueba con otro nombre o explora toda la carta.</p><Button variant="outline" onClick={clearFilters}>Ver toda la carta</Button></div>}
          {!products.loading && products.data && products.data.data.length > 0 && <div className="product-grid">{products.data.data.map(product => <ProductCard key={product.id} product={product} category={categories.data?.find(category => category.id === product.categoryId)} onOpen={(id, element) => { trigger.current = element; setSelected(id); }} />)}</div>}
        </div>

        {meta && meta.totalPages > 1 && <nav className="pagination" aria-label="Paginación de platos"><Button variant="outline" size="small" disabled={meta.page <= 1} onClick={() => changePage(meta.page - 1)}>Anterior</Button><span aria-live="polite">Página {meta.page} de {meta.totalPages}</span><Button variant="outline" size="small" disabled={meta.page >= meta.totalPages} onClick={() => changePage(meta.page + 1)}>Siguiente</Button></nav>}
        <p className="menu-footnote">Precios en soles (PEN). Los tiempos de preparación son aproximados e ilustrativos.</p>
      </section>

      <section id="esencia" className="essence-section container" aria-labelledby="essence-title"><Flower2 size={40} strokeWidth={1} aria-hidden="true" /><span className="eyebrow">Nuestra esencia</span><h2 id="essence-title">Hay sabores que se recuerdan.<br /><em>Y mesas que nos reúnen.</em></h2><p>En Saborfusión, la carta es una invitación a disfrutar la riqueza de la cocina peruana, un plato a la vez.</p><div className="coming-features"><span><ShoppingBag size={16} aria-hidden="true" />Tu selección, en un solo lugar</span><span><Sparkles size={16} aria-hidden="true" />Asistente Saborfusión para descubrir sabores</span></div><small>Recomendaciones de nuestra carta actual</small></section>
    </main>

    <footer className="site-footer container"><a href="#inicio" className="brand footer-brand" aria-label="Saborfusión Restaurant"><RestaurantBrand/></a><p>El Perú se disfruta a la mesa.</p><a href="#carta">Volver a la carta ↑</a></footer>
    <div className="floating-actions">
      <Button className="cart-trigger" onClick={event => { cartTrigger.current = event.currentTarget; setCartOpen(true); }} aria-label={`Abrir carrito, ${cart.count} ${cart.count === 1 ? 'producto' : 'productos'}`}><ShoppingBag size={18} aria-hidden="true" /><span>Mi pedido</span><b className="cart-badge" aria-hidden="true">{cart.count}</b></Button>
      <Button className="assistant-trigger" onClick={event => { trigger.current = event.currentTarget; setAssistantOpen(true); }} aria-label="Asistente Saborfusión">
        <img className="assistant-character" src="/images/asistente-boton.webp" alt="" width="280" height="358" draggable={false}/>
        <span>Asistente<span className="assistant-brand-name"> Saborfusión</span><small>Te ayudamos a elegir</small></span>
      </Button>
      {!cartOpen && selected === null && !assistantOpen && (cart.state.announcement.text || cart.storageIssue) && <div className="cart-toast"><CartFeedback />{cart.storageIssue && <p role="alert">No se pudo guardar el carrito en este navegador; se conserva solo en esta pestaña.</p>}</div>}
    </div>

    <Dialog open={selected !== null} onOpenChange={open => { if (!open) setSelected(null); }}><DialogContent className="product-dialog" onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus(); }}>{selected && <ProductDetail id={selected} categoryName={selectedCategory?.name} />}</DialogContent></Dialog>
    <Suspense fallback={null}><GastronomicAssistant open={assistantOpen} onOpenChange={setAssistantOpen} onView={id=>{setAssistantOpen(false);setSelected(id);}}/></Suspense>
    <CartDrawer open={cartOpen} onOpenChange={setCartOpen} trigger={cartTrigger} />
    <MyOrders open={ordersOpen} onOpenChange={setOrdersOpen} trigger={ordersTrigger}/>
  </RatingsProvider>;
}

export default function App() {
  const path=window.location.pathname.replace(/\/+$/,'');
  if(['/personal','/mozo','/cocina','/caja','/admin/tables'].includes(path)||path==='/admin'||path.startsWith('/admin/'))return <Suspense fallback={<p role="status">Abriendo Saborfusión Personal…</p>}><PersonalPortal initialRole={path==='/caja'?'CASHIER':path==='/cocina'?'KITCHEN':path==='/admin'||path.startsWith('/admin/')&&path!=='/admin/tables'?'ADMIN':'WAITER'}/></Suspense>;
  return <DiningProvider><CartProvider><MenuApp /></CartProvider></DiningProvider>;
}
