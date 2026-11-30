import { useState, type FormEvent } from 'react';
import { Plus, TriangleAlert } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { adminRequest, AdminError } from './api';
import { useAdminData } from './resource';

const units = { KG: 'kg', L: 'L', UNIT: 'unid.' } as const;
const defaultMinimum = { KG: '1', L: '1', UNIT: '5' } as const;
const decimal = /^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/;
type Unit = keyof typeof units;
interface Ingredient { id: string; name: string; unit: Unit; quantity: string | null; lowStockThreshold?: string | null; version: number }
interface Recipe { productId: string; name: string; ingredientIds: string[]; version: number }
interface Access { csrf: string; onUnauthorized: () => void }

const formatter = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 3 });
function balance(ingredient: Ingredient) {
  return ingredient.quantity === null ? 'Sin registrar' : formatter.format(Number(ingredient.quantity)) + ' ' + units[ingredient.unit];
}
function matches(name: string, query: string) {
  const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return normalize(name).includes(normalize(query.trim()));
}

export default function AdminPantry({ csrf, onUnauthorized }: Access) {
  const ingredients = useAdminData<{ data: Ingredient[] }>('/ingredients', onUnauthorized);
  const recipes = useAdminData<{ data: Recipe[] }>('/recipes', onUnauthorized);
  const [tab, setTab] = useState<'ingredients' | 'recipes'>('ingredients');
  const [query, setQuery] = useState('');
  const [ingredient, setIngredient] = useState<Ingredient | 'new' | null>(null);
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [notice, setNotice] = useState('');
  const items = ingredients.data?.data ?? [];
  const byId = new Map(items.map(item => [item.id, item]));
  const error = ingredients.error || (tab === 'recipes' ? recipes.error : '');
  const loading = ingredients.loading || (tab === 'recipes' && recipes.loading);
  const ingredientRows = items.filter(item => matches(item.name, query));
  const recipeRows = (recipes.data?.data ?? []).filter(item => matches(item.name, query));

  function choose(value: typeof tab) {
    setTab(value);
    setQuery('');
    setNotice('');
  }

  return <section aria-label="Control de insumos">
    <div className="admin-pantry-tabs" aria-label="Vistas de insumos">
      <button className={tab === 'ingredients' ? 'admin-primary' : 'admin-subtle'} aria-pressed={tab === 'ingredients'} onClick={() => choose('ingredients')}>Existencias</button>
      <button className={tab === 'recipes' ? 'admin-primary' : 'admin-subtle'} aria-pressed={tab === 'recipes'} onClick={() => choose('recipes')}>Recetas por plato</button>
    </div>
    <div className="admin-toolbar admin-pantry-toolbar">
      <label>{tab === 'ingredients' ? 'Buscar insumo' : 'Buscar plato'}<input type="search" value={query} onChange={event => setQuery(event.target.value)}/></label>
      {tab === 'ingredients' && <button className="admin-primary" onClick={() => { setNotice(''); setIngredient('new'); }}><Plus size={17}/>Agregar insumo</button>}
      <button className="admin-subtle" onClick={() => { ingredients.refresh(); recipes.refresh(); }}>Actualizar lista</button>
    </div>
    {error && <p className="admin-message" role="alert">{error}</p>}
    {notice && <p className="admin-message" role="status">{notice}</p>}
    {loading && !ingredients.data && <p role="status">Cargando insumos…</p>}
    {tab === 'ingredients' ? <ul className="admin-pantry-list">
      {ingredientRows.map(item => {
        const quantity = item.quantity === null ? null : Number(item.quantity);
        const empty = quantity === 0;
        const low = quantity !== null && quantity <= Number(item.lowStockThreshold ?? defaultMinimum[item.unit]);
        return <li key={item.id}>
          <strong>{item.name}</strong>
          <span className={empty ? 'is-empty' : undefined}>{balance(item)}</span>
          <div className="admin-pantry-actions">
            {low && <span className="admin-pantry-warning" data-empty={empty}>
              <TriangleAlert size={13} aria-hidden="true"/>{empty ? 'Agotado' : 'Stock bajo'}
            </span>}
            <button className="admin-subtle" aria-label={'Editar insumo ' + item.name} onClick={() => { setNotice(''); setIngredient(item); }}>Editar</button>
          </div>
        </li>;
      })}
    </ul> : <ul className="admin-pantry-list admin-recipe-list">
      {recipeRows.map(item => <li key={item.productId}>
        <div><strong>{item.name}</strong><small>{item.ingredientIds.map(id => byId.get(id)?.name).filter(Boolean).sort((a, b) => a!.localeCompare(b!, 'es')).join(', ') || 'Sin ingredientes asignados'}</small></div>
        <button className="admin-subtle" disabled={loading || !ingredients.data} aria-label={'Editar receta de ' + item.name} onClick={() => { setNotice(''); setRecipe(item); }}>Editar receta</button>
      </li>)}
    </ul>}
    {!loading && !error && (tab === 'ingredients' ? !ingredientRows.length : !recipeRows.length) && <p className="admin-empty">{tab === 'ingredients' ? 'No se encontraron insumos.' : 'No se encontraron platos.'}</p>}
    {ingredient && <IngredientEditor value={ingredient === 'new' ? null : ingredient} csrf={csrf} onUnauthorized={onUnauthorized}
      onClose={() => { setIngredient(null); ingredients.refresh(); }} onSaved={() => setNotice('Insumo guardado.')}/>}
    {recipe && <RecipeEditor recipe={recipe} ingredients={items} csrf={csrf} onUnauthorized={onUnauthorized}
      onClose={() => { setRecipe(null); recipes.refresh(); }} onSaved={() => setNotice('Receta guardada.')}/>}
  </section>;
}

interface EditorProps extends Access { onClose: () => void; onSaved: () => void }

function IngredientEditor({ value, csrf, onUnauthorized, onClose, onSaved }: EditorProps & { value: Ingredient | null }) {
  const [name, setName] = useState(value?.name ?? '');
  const [unit, setUnit] = useState<Unit>(value?.unit ?? 'KG');
  const [quantity, setQuantity] = useState(value?.quantity ?? '');
  const [minimum, setMinimum] = useState(value?.lowStockThreshold ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const amount = quantity.trim().replace(',', '.');
    const threshold = minimum.trim().replace(',', '.');
    if ([amount, threshold].some(entry => entry && !decimal.test(entry))) {
      setError('Usa cantidades iguales o mayores que cero, con hasta tres decimales.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const body = { name: name.trim(), unit, quantity: amount || null, lowStockThreshold: threshold || null };
      if (value) await adminRequest('/ingredients/' + value.id, 'PATCH', { ...body, version: value.version }, csrf);
      else await adminRequest('/ingredients', 'POST', body, csrf);
      onSaved();
      onClose();
    } catch (cause) {
      if (cause instanceof AdminError && cause.status === 401) onUnauthorized();
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar el insumo.');
    } finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="admin-dialog">
      <DialogTitle>{value ? 'Editar insumo' : 'Agregar insumo'}</DialogTitle>
      <DialogDescription>Registra la cantidad que queda en el almacén. Deja el campo vacío si todavía falta contarla.</DialogDescription>
      <form className="admin-form" onSubmit={save}>
        <label>Nombre<input required maxLength={100} value={name} onChange={event => setName(event.target.value)}/></label>
        <div className="admin-two">
          <label>Unidad de medida<select value={unit} onChange={event => setUnit(event.target.value as Unit)}><option value="KG">Kilogramos</option><option value="L">Litros</option><option value="UNIT">Unidades</option></select></label>
          <label>Cantidad restante<input inputMode="decimal" value={quantity} onChange={event => setQuantity(event.target.value)}/></label>
        </div>
        <label>Mínimo para alerta ({units[unit]})
          <input inputMode="decimal" placeholder={defaultMinimum[unit]} value={minimum} onChange={event => setMinimum(event.target.value)} aria-describedby="pantry-default-minimum"/>
        </label>
        <small id="pantry-default-minimum">Si lo dejas vacío, se avisa cuando queden {defaultMinimum[unit]} {units[unit]} o menos.</small>
        {error && <p className="admin-message" role="alert">{error}</p>}
        <div className="admin-form-actions"><button type="button" className="admin-subtle" disabled={busy} onClick={onClose}>Cancelar</button><button className="admin-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar insumo'}</button></div>
      </form>
    </DialogContent>
  </Dialog>;
}

function RecipeEditor({ recipe, ingredients, csrf, onUnauthorized, onClose, onSaved }: EditorProps & { recipe: Recipe; ingredients: Ingredient[] }) {
  const [selected, setSelected] = useState(() => new Set(recipe.ingredientIds));
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await adminRequest('/recipes/' + recipe.productId, 'PATCH', { version: recipe.version, ingredientIds: [...selected] }, csrf);
      onSaved();
      onClose();
    } catch (cause) {
      if (cause instanceof AdminError && cause.status === 401) onUnauthorized();
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar la receta.');
    } finally { setBusy(false); }
  }
  function choose(id: string, include: boolean) {
    setSelected(current => {
      const next = new Set(current);
      if (include) next.add(id);
      else next.delete(id);
      return next;
    });
  }
  const results = ingredients.filter(item => matches(item.name, query));
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="admin-dialog">
      <DialogTitle>Receta de {recipe.name}</DialogTitle>
      <DialogDescription>Selecciona los insumos que usa este plato.</DialogDescription>
      <form className="admin-form" onSubmit={save}>
        <label>Buscar en insumos<input type="search" value={query} onChange={event => setQuery(event.target.value)}/></label>
        <fieldset className="admin-recipe-ingredients">
          <legend>Ingredientes · {selected.size} seleccionados</legend>
          {results.map(item => <label className="admin-check" key={item.id}>
            <input type="checkbox" checked={selected.has(item.id)} onChange={event => choose(item.id, event.target.checked)}/>
            <span>{item.name}</span><small>{balance(item)}</small>
          </label>)}
          {!results.length && <p>No se encontraron insumos.</p>}
        </fieldset>
        {error && <p className="admin-message" role="alert">{error}</p>}
        <div className="admin-form-actions"><button type="button" className="admin-subtle" disabled={busy} onClick={onClose}>Cancelar</button><button className="admin-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar receta'}</button></div>
      </form>
    </DialogContent>
  </Dialog>;
}
