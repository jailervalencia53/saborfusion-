import {useEffect,useState,type FormEvent} from 'react';
import {ImagePlus,Plus,Upload} from 'lucide-react';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {ProductImage} from '@/components/product-image';
import type {Category,Product} from '@/lib/api';
import {formatCents,priceToCents,isValidPrice} from '@/lib/money';
import images from '@/generated/dish-images.json';
import {adminRequest,AdminError} from './api';
import {useAdminData} from './resource';
const empty={name:'',description:'',categoryId:'',price:'',preparationMinutes:15,available:true,imageUrl:null as string|null};
type Draft=typeof empty&{id?:string};
type StockProduct = Product & {
 inventory?: { quantity: number | null; reserved: number; availableQuantity: number | null; version: number };
};
export default function AdminProducts({csrf,onUnauthorized}:{csrf:string;onUnauthorized:()=>void}){
 const products=useAdminData<{data:StockProduct[]}>('/products?limit=100',onUnauthorized),categories=useAdminData<{data:Category[]}>('/categories?limit=100',onUnauthorized);
 const [draft,setDraft]=useState<Draft|null>(null),[q,setQ]=useState(''),[category,setCategory]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[imageBusy,setImageBusy]=useState(false),[pendingId,setPendingId]=useState<string|null>(null),[notice,setNotice]=useState('');
 const [stockProduct,setStockProduct]=useState<StockProduct|null>(null);
 async function save(event:FormEvent){event.preventDefault();if(!draft||busy||imageBusy)return;if(!isValidPrice(draft.price)){setError('Introduce un precio válido en soles, con hasta dos decimales.');return;}setBusy(true);setError('');try{const {id,...body}=draft;await adminRequest('/products'+(id?'/'+id:''),id?'PATCH':'POST',body,csrf);setDraft(null);products.refresh();}catch(cause){setError(cause instanceof Error?cause.message:'No se pudo guardar.');if(cause instanceof AdminError&&cause.status===401)onUnauthorized();}finally{setBusy(false);}}
 async function toggleAvailability(product:Product){
  if(pendingId||products.loading||busy)return;
  setPendingId(product.id);setError('');setNotice('');
  try{await adminRequest('/products/'+product.id,'PATCH',{available:!product.available},csrf);products.refresh();setNotice(product.available?product.name+' se pausó en la carta.':product.name+' se activó en la carta.');}
  catch(cause){setError(cause instanceof Error?cause.message:'No se pudo cambiar la disponibilidad.');if(cause instanceof AdminError&&cause.status===401)onUnauthorized();}
  finally{setPendingId(null);}
 }
 const rows=(products.data?.data??[]).filter(p=>p.name.toLocaleLowerCase('es').includes(q.toLocaleLowerCase('es'))&&(!category||p.categoryId===category));
 return <section><div className="admin-toolbar"><label>Buscar productos<input type="search" value={q} onChange={e=>setQ(e.target.value)} placeholder="Nombre del plato"/></label><label>Categoría<select value={category} onChange={e=>setCategory(e.target.value)}><option value="">Todas</option>{categories.data?.data.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><button className="admin-primary" onClick={()=>{setError('');setDraft({...empty,categoryId:categories.data?.data.find(c=>c.active)?.id??''});}}><Plus size={17}/>Agregar producto</button></div>
 {(products.error||categories.error)&&<p role="alert" className="admin-message">{products.error||categories.error}</p>}{products.loading&&!products.data&&<p role="status">Cargando productos…</p>}
 {!draft&&error&&<p role="alert" className="admin-message">{error}</p>}{notice&&<p role="status" className="admin-message">{notice}</p>}
 <div className="admin-mini-products">{rows.map(p=><article className={'admin-product-tile'+(!p.available||p.inventory?.availableQuantity===0?' unavailable':'')} key={p.id}><div className="admin-product-photo"><ProductImage src={p.imageUrl} name={p.name}/></div><span className="eyebrow">{categories.data?.data.find(c=>c.id===p.categoryId)?.name??'Categoría'}</span><h3>{p.name}</h3><strong>{formatCents(priceToCents(p.price))}</strong><small className="admin-product-stock">{p.inventory?.availableQuantity==null?'Sin límite':p.inventory.availableQuantity===0?'Agotado':p.inventory.availableQuantity+' porciones disponibles'}{p.inventory?.reserved?' · '+p.inventory.reserved+' reservadas':''}</small><div className="admin-product-actions"><button className="admin-subtle" disabled={busy||pendingId!==null} onClick={()=>{setError('');setDraft({id:p.id,name:p.name,description:p.description,categoryId:p.categoryId,price:p.price,preparationMinutes:p.preparationMinutes,available:p.available,imageUrl:p.imageUrl});}}>Editar</button><button className="admin-subtle" disabled={busy||products.loading||pendingId!==null} onClick={()=>void toggleAvailability(p)}>{pendingId===p.id?'Guardando...':p.available?'Desactivar':'Activar'}</button><button className="admin-subtle" disabled={busy||products.loading||pendingId!==null} onClick={()=>setStockProduct(p)}>Existencias</button></div>{!p.available&&<small className="admin-product-stock">Pausado</small>}</article>)}</div>{!rows.length&&!products.loading&&<p className="admin-empty">No hay productos con estos filtros.</p>}
 <Dialog open={draft!==null} onOpenChange={open=>{if(!open&&!busy&&!imageBusy)setDraft(null);}}><DialogContent className="admin-dialog"><DialogTitle>{draft?.id?'Editar producto':'Agregar producto'}</DialogTitle><DialogDescription>Edita los datos del plato. Su precio histórico en pedidos anteriores se conserva.</DialogDescription>{draft&&<form className="admin-form" onSubmit={save}><label>Nombre del producto<input required maxLength={150} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label><label>Descripción<textarea required maxLength={2000} value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})}/></label><label>Categoría del producto<select required value={draft.categoryId} onChange={e=>setDraft({...draft,categoryId:e.target.value})}><option value="">Seleccionar</option>{categories.data?.data.map(c=><option key={c.id} value={c.id}>{c.name}{!c.active?' (inactiva)':''}</option>)}</select></label><div className="admin-two"><label>Precio PEN<input required inputMode="decimal" value={draft.price} onChange={e=>setDraft({...draft,price:e.target.value})}/></label><label>Preparación en minutos<input required type="number" min={1} max={240} value={draft.preparationMinutes} onChange={e=>setDraft({...draft,preparationMinutes:Number(e.target.value)})}/></label></div>
 <ImagePicker value={draft.imageUrl} csrf={csrf} onChange={url=>setDraft(current=>current?{...current,imageUrl:url}:current)} onUnauthorized={onUnauthorized} onBusyChange={setImageBusy}/>
 <label className="admin-check"><input type="checkbox" checked={draft.available} onChange={e=>setDraft({...draft,available:e.target.checked})}/>Disponible en la carta</label><small>Desmarca esta opción para desactivar el producto sin borrarlo.</small>{error&&<p role="alert" className="admin-message">{error}</p>}<div className="admin-form-actions"><button type="button" className="admin-subtle" disabled={busy||imageBusy} onClick={()=>{setDraft(null);setError('');}}>Cancelar</button><button className="admin-primary" disabled={busy||imageBusy}>{busy?'Guardando…':'Guardar producto'}</button></div></form>}</DialogContent></Dialog>
 {stockProduct&&<StockEditor product={stockProduct} csrf={csrf} onUnauthorized={onUnauthorized} onClose={()=>{setStockProduct(null);products.refresh();}} onSaved={()=>setNotice('Existencias de '+stockProduct.name+' actualizadas.')}/>}
 </section>;
}
function StockEditor({product,csrf,onUnauthorized,onClose,onSaved}:{product:StockProduct;csrf:string;onUnauthorized:()=>void;onClose:()=>void;onSaved:()=>void}){
 const [quantity,setQuantity]=useState(product.inventory?.quantity?.toString()??'');
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 async function saveStock(event:FormEvent){
  event.preventDefault();
  if(busy)return;
  const amount=Number(quantity);
  if(!quantity||!Number.isInteger(amount)||amount<0||amount>1000000){
   setError('Ingresa un número entero entre 0 y 1 000 000.');
   return;
  }
  setBusy(true);setError('');
  try{
   await adminRequest('/products/'+product.id+'/stock','PATCH',{quantity:amount,version:product.inventory?.version??0},csrf);
   onSaved();onClose();
  }catch(cause){
   setError(cause instanceof Error?cause.message:'No se pudieron guardar las existencias.');
   if(cause instanceof AdminError&&cause.status===401)onUnauthorized();
  }finally{setBusy(false);}
 }
 return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose();}}>
  <DialogContent className="admin-dialog">
   <DialogTitle>Existencias de {product.name}</DialogTitle>
   <DialogDescription>Indica cuántas porciones quedan, incluidas las reservadas. Con cero porciones el plato se agota en la carta.</DialogDescription>
   <form className="admin-form" onSubmit={saveStock}>
    <label>Porciones preparadas<input type="number" required min={product.inventory?.reserved??0} max={1000000} step={1} value={quantity} onChange={event=>setQuantity(event.target.value)}/></label>
    {(product.inventory?.reserved??0)>0&&<small>Porciones reservadas: {product.inventory?.reserved}</small>}
    {error&&<p role="alert" className="admin-message">{error}</p>}
    <div className="admin-form-actions">
     <button type="button" className="admin-subtle" disabled={busy} onClick={onClose}>Cerrar</button>
     <button className="admin-primary" disabled={busy}>{busy?'Guardando…':'Guardar existencias'}</button>
    </div>
   </form>
  </DialogContent>
 </Dialog>;
}
function ImagePicker({value,csrf,onChange,onUnauthorized,onBusyChange}:{value:string|null;csrf:string;onChange:(v:string|null)=>void;onUnauthorized:()=>void;onBusyChange:(busy:boolean)=>void}){
 const gallery=useAdminData<{data:{name:string;url:string}[]}>('/images',onUnauthorized);const [error,setError]=useState(''),[uploading,setUploading]=useState(false);
 const choices=[...images,...(gallery.data?.data??[])];
 async function upload(file:File){setError('');if(file.size>5*1024*1024){setError('La imagen debe pesar como máximo 5 MB.');return;}setUploading(true);onBusyChange(true);try{const body=new FormData();body.append('image',file);const response=await fetch('/api/admin/images/upload',{method:'POST',credentials:'same-origin',headers:{'X-Admin-Request':'1','X-CSRF-Token':csrf},body,signal:AbortSignal.timeout(25000)});const result=await response.json() as {url:string;message?:string};if(!response.ok){if(response.status===401)onUnauthorized();throw Error(result.message??'No se pudo subir la imagen.');}onChange(result.url);gallery.refresh();}catch(cause){setError(cause instanceof Error?cause.message:'No se pudo subir.');}finally{setUploading(false);onBusyChange(false);}}
 useEffect(()=>{setError('');},[value]);
 return <fieldset className="admin-image-picker"><legend><ImagePlus size={17}/>Fotografía del plato</legend><div className="admin-photo-preview"><ProductImage src={value} name="Vista previa del plato"/></div><label className="admin-upload"><Upload size={17}/>{uploading?'Subiendo imagen…':'Subir desde galería o archivos'}<input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Subir imagen del producto" disabled={uploading} onChange={e=>{const file=e.target.files?.[0];if(file)void upload(file);e.target.value='';}}/></label><p>JPG, PNG o WebP · Hasta 5 MB</p><div className="admin-image-gallery" role="group" aria-label="Galería de imágenes">{choices.map(image=><button type="button" key={image.url} className={image.url===value?'selected':''} onClick={()=>onChange(image.url)} aria-label={'Seleccionar '+image.name} aria-pressed={image.url===value}><img src={image.url} alt={image.name} loading="lazy"/></button>)}</div><button type="button" className="admin-subtle" onClick={()=>onChange(null)}>Sin fotografía</button>{(error||gallery.error)&&<p className="admin-message" role="alert">{error||gallery.error}</p>}</fieldset>;
}
