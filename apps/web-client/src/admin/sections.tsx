import {useState,type FormEvent} from 'react';
import {Download,ExternalLink,Printer,Trash2,Star,Plus,KeyRound,Users} from 'lucide-react';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {adminRequest,AdminError} from './api';
import {useAdminData} from './resource';
type Props={csrf:string;onUnauthorized:()=>void};
type Table={id:string;number:number;capacity:number;active:boolean;status:string;qrEnabled:boolean;qrActive?:boolean};
type Qr={tableNumber:number;pngBase64:string;pdfBase64:string;url?:string};
const roles:Record<string,string>={ADMIN:'Administrador',WAITER:'Mozo',KITCHEN:'Cocina',CASHIER:'Caja'};
function message(e:unknown){return e instanceof Error?e.message:'No se pudo completar la operación.';}
export default function Sections({section,...props}:Props&{section:string}){return section==='Mesas y QR'?<Tables {...props}/>:section==='Personal'?<Personnel {...props}/>:section==='Reseñas'?<Reviews {...props}/>:<Categories {...props}/>;}
function Categories({csrf,onUnauthorized}:Props){
 const data=useAdminData<{data:{id:string;name:string;description:string|null;active:boolean}[]}>('/categories?limit=100',onUnauthorized);
 const [draft,setDraft]=useState<{id?:string;name:string;description:string;active:boolean}|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function save(e:FormEvent){e.preventDefault();if(!draft)return;setBusy(true);try{const {id,...body}=draft;await adminRequest('/categories'+(id?'/'+id:''),id?'PATCH':'POST',body,csrf);setDraft(null);data.refresh();}catch(e){setError(message(e));if(e instanceof AdminError&&e.status===401)onUnauthorized();}finally{setBusy(false);}}
 return <><button className="admin-primary" onClick={()=>{setError('');setDraft({name:'',description:'',active:true});}}><Plus size={17}/>Agregar categoría</button>{data.error&&<p role="alert">{data.error}</p>}<div className="admin-mini-products">{data.data?.data.map(c=><article className="admin-product-tile" key={c.id}><span className="eyebrow">{c.active?'Activa':'Inactiva'}</span><h3>{c.name}</h3><p>{c.description}</p><button className="admin-subtle" onClick={()=>{setError('');setDraft({...c,description:c.description??''});}}>Editar</button></article>)}</div><Dialog open={!!draft} onOpenChange={o=>{if(!o&&!busy)setDraft(null);}}><DialogContent className="admin-dialog"><DialogTitle>{draft?.id?'Editar categoría':'Nueva categoría'}</DialogTitle><DialogDescription>Organiza los platos de la carta.</DialogDescription>{draft&&<form className="admin-form" onSubmit={save}><label>Nombre<input required maxLength={100} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label><label>Descripción<textarea maxLength={1000} value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})}/></label><label className="admin-check"><input type="checkbox" checked={draft.active} onChange={e=>setDraft({...draft,active:e.target.checked})}/>Activa</label>{error&&<p role="alert">{error}</p>}<div className="admin-form-actions"><button type="button" className="admin-subtle" disabled={busy} onClick={()=>{setDraft(null);setError('');}}>Cancelar</button><button className="admin-primary" disabled={busy}>Guardar categoría</button></div></form>}</DialogContent></Dialog></>;
}
type AdminReview={id:string;stars:number;comment:string;kind:'PRODUCT'|'EXPERIENCE';status:'PENDING'|'APPROVED'|'HIDDEN';productName:string|null};
function Reviews({csrf,onUnauthorized}:Props){
 const [page,setPage]=useState(1);
 const data=useAdminData<{data:AdminReview[];total:number}>('/reviews?page='+page,onUnauthorized);
 const [selected,setSelected]=useState<AdminReview|null>(null);
 const [reason,setReason]=useState('');
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 function close(){setSelected(null);setReason('');setError('');}
 async function approve(event:FormEvent){
  event.preventDefault();
  if(!selected||busy)return;
  const detail=reason.trim();
  if(detail.length<10){setError('Escribe un motivo de al menos 10 caracteres.');return;}
  setBusy(true);setError('');
  try{
   await adminRequest('/reviews/'+selected.id+'/moderate','POST',{status:'APPROVED',reason:detail},csrf);
   close();data.refresh();
  }catch(cause){
   setError(message(cause));
   if(cause instanceof AdminError&&cause.status===401)onUnauthorized();
  }finally{setBusy(false);}
 }
 return <>
  {data.error&&<p role="alert">{data.error}</p>}
  {data.loading&&<p role="status">Consultando reseñas…</p>}
  <div className="admin-reviews">{data.data?.data.map(review=><article key={review.id} className="admin-review">
   {review.kind==='PRODUCT'&&review.productName&&<h3>{review.productName}</h3>}
   <div aria-label={review.stars+' de 5 estrellas'}>{[1,2,3,4,5].map(n=><Star key={n} size={18} fill={n<=review.stars?'currentColor':'none'} aria-hidden="true"/>)}</div>
   <p>{review.comment||'Sin comentario.'}</p>
   {review.kind==='PRODUCT'&&review.status==='PENDING'&&<button className="admin-subtle" disabled={busy||data.loading} onClick={()=>setSelected(review)}>Aprobar valoración</button>}
   {review.kind==='PRODUCT'&&review.status==='APPROVED'&&<small className="admin-pill">Aprobada</small>}
  </article>)}</div>
  {data.data?.total===0&&<p>No hay reseñas todavía.</p>}
  <div className="admin-actions"><button className="admin-subtle" disabled={page===1||data.loading} onClick={()=>setPage(page-1)}>Anterior</button><span>Página {page}</span><button className="admin-subtle" disabled={!data.data||page*30>=data.data.total||data.loading} onClick={()=>setPage(page+1)}>Siguiente</button></div>
  <Dialog open={selected!==null} onOpenChange={open=>{if(!open&&!busy)close();}}><DialogContent className="admin-dialog">
   <DialogTitle>Aprobar valoración</DialogTitle>
   <DialogDescription>{selected?.productName?'La valoración de '+selected.productName+' contará para el promedio del plato.':'La valoración contará para el promedio del plato.'}</DialogDescription>
   <form className="admin-form" onSubmit={approve}>
    <label>Motivo de aprobación<textarea value={reason} onChange={event=>setReason(event.target.value)} required minLength={10} maxLength={300}/></label>
    {error&&<p className="admin-message" role="alert">{error}</p>}
    <div className="admin-form-actions"><button type="button" className="admin-subtle" disabled={busy} onClick={close}>Cancelar</button><button className="admin-primary" disabled={busy}>{busy?'Aprobando…':'Confirmar aprobación'}</button></div>
   </form>
  </DialogContent></Dialog>
 </>;
}
function download(base64:string,mime:string,name:string){const a=document.createElement('a');a.href='data:'+mime+';base64,'+base64;a.download=name;a.click();}
function qrHref(value?:string){
 if(!value)return null;
 try{
  const url=new URL(value);
  const tokens=new URLSearchParams(url.hash.slice(1)).getAll('qr');
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||tokens.length!==1||!/^[a-f0-9]{64}$/.test(tokens[0]!))return null;
  return url.toString();
 }catch{return null;}
}
function QrPreview({table,onUnauthorized}:{table:Table;onUnauthorized:()=>void}){
 const {data,error}=useAdminData<Qr>('/qr/'+table.id,onUnauthorized);
 if(!data)return <p role={error?'alert':'status'}>{error??'Cargando QR…'}</p>;
 const href=table.active&&(table.qrActive??table.qrEnabled)&&table.status!=='OUT_OF_SERVICE'?qrHref(data.url):null;
 return <div>
  <img className="admin-qr" src={'data:image/png;base64,'+data.pngBase64} alt={'QR oficial de mesa '+table.number}/>
  {href&&<a className="admin-subtle admin-qr-open" href={href} target="_blank" rel="noopener noreferrer" aria-label={'Abrir carta de mesa '+table.number} title="Abrir en una pestaña nueva"><ExternalLink size={15} aria-hidden="true"/>Abrir carta</a>}
 </div>;
}
function Tables({csrf,onUnauthorized}:Props){
 const tables=useAdminData<{data:Table[]}>('/tables',onUnauthorized);const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[draft,setDraft]=useState<{id?:string;number:number;capacity:number}|null>(null),[confirm,setConfirm]=useState<Table|null>(null);
 async function run(action:()=>Promise<void>){setBusy(true);setError('');setNotice('');try{await action();}catch(e){setError(message(e));if(e instanceof AdminError&&e.status===401)onUnauthorized();}finally{setBusy(false);}}
 async function files(t:Table,pdf:boolean){await run(async()=>{const q=await adminRequest<Qr>('/qr/'+t.id+'?format=files');download(pdf?q.pdfBase64:q.pngBase64,pdf?'application/pdf':'image/png','mesa-'+String(t.number).padStart(2,'0')+(pdf?'.pdf':'.png'));});}
 async function printAll(){const win=window.open('','_blank');if(!win){setError('Permite abrir la ventana de impresión.');return;}win.opener=null;win.document.title='Saborfusión · Mesas y QR';await run(async()=>{try{const style=win.document.createElement('style');style.textContent='body{font-family:Georgia;text-align:center}main{display:grid;grid-template-columns:1fr 1fr;gap:20px}article{break-inside:avoid;border:1px solid #ccc;padding:20px}img{width:200px}';win.document.head.append(style);const main=win.document.createElement('main');win.document.body.append(main);for(const t of tables.data?.data.filter(t=>t.qrEnabled&&t.active)??[]){const q=await adminRequest<Qr>('/qr/'+t.id+'?format=files');const article=win.document.createElement('article'),title=win.document.createElement('h2'),brand=win.document.createElement('p'),img=win.document.createElement('img');title.textContent='MESA '+String(t.number).padStart(2,'0');brand.textContent='Saborfusión Restaurant';img.src='data:image/png;base64,'+q.pngBase64;article.append(brand,title,img);main.append(article);await img.decode();}win.focus();win.print();}catch(e){win.close();throw e;}});}
 return <><div className="admin-toolbar"><p>Imprime el QR oficial y colócalo en cada mesa.</p><button className="admin-subtle" disabled={busy||!tables.data} onClick={()=>void printAll()}><Printer size={16}/>Imprimir todos</button><button className="admin-primary" onClick={()=>setDraft({number:Math.max(0,...(tables.data?.data.map(t=>t.number)??[]))+1,capacity:4})}><Plus size={16}/>Agregar mesa</button></div>{(error||tables.error)&&<p role="alert">{error||tables.error}</p>}{notice&&<p role="status">{notice}</p>}<div className="admin-table-grid">{tables.data?.data.map(t=><article className="admin-table-card" key={t.id}><header><h3>Mesa {String(t.number).padStart(2,'0')}</h3><span className="admin-pill">{!t.active?'Inactiva':t.status==='OCCUPIED'?'Ocupada':'Libre'}</span></header>{t.qrEnabled?<QrPreview table={t} onUnauthorized={onUnauthorized}/>:<div className="admin-no-qr">Sin QR activo</div>}<p>Escanea para la carta y pedir</p><small>{t.capacity} personas</small><div className="admin-qr-control"><span>QR {(t.qrActive??t.qrEnabled)?'encendido':'apagado'}</span><button type="button" className="admin-qr-switch" role="switch" aria-checked={t.qrActive??t.qrEnabled} aria-label={'Acceso QR de mesa '+t.number} disabled={busy||!t.qrEnabled||!t.active||t.status==='OUT_OF_SERVICE'||t.status==='OCCUPIED'} title={t.status==='OCCUPIED'?'Libera la mesa antes de apagar el QR':'Encender o apagar sin cambiar el QR impreso'} onClick={()=>void run(async()=>{await adminRequest('/tables/'+t.id+'/qr/status','PATCH',{active:!(t.qrActive??t.qrEnabled)},csrf);tables.refresh();setNotice('Acceso QR actualizado. El enlace impreso se conserva.');})}><span/></button></div>{t.status==='OCCUPIED'&&<small>El mozo debe liberar la mesa antes de apagar su QR.</small>}<div className="admin-actions"><button title="Descargar PNG" aria-label={'Descargar PNG mesa '+t.number} disabled={busy||!t.qrEnabled} onClick={()=>void files(t,false)}><Download size={18}/></button><button title="Descargar PDF" disabled={busy||!t.qrEnabled} onClick={()=>void files(t,true)}>PDF</button><button onClick={()=>setDraft({id:t.id,number:t.number,capacity:t.capacity})}>Editar</button><button title="Eliminar QR" aria-label={'Eliminar QR mesa '+t.number} disabled={busy||!t.qrEnabled||t.status==='OCCUPIED'} onClick={()=>setConfirm(t)}><Trash2 size={17}/></button>{!t.qrEnabled&&<button disabled={busy||!t.active||t.status==='OCCUPIED'} onClick={()=>void run(async()=>{await adminRequest('/tables/'+t.id+'/qr','POST',{},csrf);tables.refresh();setNotice('QR nuevo emitido. Descarga e imprime la nueva versión.');})}>Emitir QR</button>}</div></article>)}</div><Dialog open={!!draft} onOpenChange={o=>{if(!o&&!busy)setDraft(null);}}><DialogContent className="admin-dialog"><DialogTitle>{draft?.id?'Editar mesa':'Agregar mesa'}</DialogTitle><DialogDescription>La capacidad queda guardada en PostgreSQL.</DialogDescription>{draft&&<form className="admin-form" onSubmit={e=>{e.preventDefault();void run(async()=>{await adminRequest('/tables'+(draft.id?'/'+draft.id:''),draft.id?'PATCH':'POST',draft.id?{capacity:draft.capacity}:{number:draft.number,capacity:draft.capacity},csrf);setDraft(null);tables.refresh();});}}><label>Número<input required type="number" min={1} max={999} disabled={!!draft.id} value={draft.number} onChange={e=>setDraft({...draft,number:Number(e.target.value)})}/></label><label>Capacidad<input required type="number" min={1} max={30} value={draft.capacity} onChange={e=>setDraft({...draft,capacity:Number(e.target.value)})}/></label>{error&&<p role="alert">{error}</p>}<div className="admin-form-actions"><button type="button" className="admin-subtle" disabled={busy} onClick={()=>{setDraft(null);setError('');}}>Cancelar</button><button className="admin-primary" disabled={busy}>Guardar mesa</button></div></form>}</DialogContent></Dialog><Dialog open={!!confirm} onOpenChange={o=>{if(!o&&!busy)setConfirm(null);}}><DialogContent className="admin-dialog"><DialogTitle>Eliminar QR de mesa {confirm?.number}</DialogTitle><DialogDescription>El enlace impreso dejará de funcionar. La mesa, sus visitas y pedidos se conservarán.</DialogDescription>{error&&<p role="alert">{error}</p>}<button className="admin-primary" disabled={busy} onClick={()=>void run(async()=>{await adminRequest('/tables/'+confirm?.id+'/qr','DELETE',undefined,csrf);setConfirm(null);tables.refresh();setNotice('QR eliminado. Los datos de la mesa se conservaron.');})}>Eliminar QR</button></DialogContent></Dialog></>;
}
function Personnel({csrf,onUnauthorized}:Props){
 const people=useAdminData<{data:{id:string;username:string;role:string;configured:boolean}[]}>('/personnel',onUnauthorized);const [draft,setDraft]=useState<{id?:string;username:string;role:string;password:string;repeat:string}|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 async function save(e:FormEvent){e.preventDefault();if(!draft)return;if(draft.password!==draft.repeat){setError('Las contraseñas no coinciden.');return;}setBusy(true);try{await adminRequest('/personnel'+(draft.id?'/'+draft.id+'/password':''),draft.id?'PATCH':'POST',draft.id?{password:draft.password}:{username:draft.username,role:draft.role,password:draft.password},csrf);setNotice(draft.id?'Contraseña actualizada. Las sesiones anteriores de esta cuenta se invalidan.':'Usuario creado. Ingresa desde Personal con su rol y contraseña.');setDraft(null);people.refresh();}catch(e){setError(message(e));if(e instanceof AdminError&&e.status===401)onUnauthorized();}finally{setBusy(false);}}
 return <><div className="admin-toolbar"><p>Usuarios reales, con acceso independiente por rol y contraseña.</p><button className="admin-primary" onClick={()=>{setError('');setDraft({username:'',role:'WAITER',password:'',repeat:''});}}><Plus size={17}/>Agregar usuario</button></div>{people.error&&<p role="alert">{people.error}</p>}{notice&&<p role="status">{notice}</p>}<div className="admin-mini-products">{people.data?.data.map(p=><article className="admin-product-tile" key={p.id}><Users size={22}/><span className="eyebrow">{roles[p.role]}</span><h3>{p.username}</h3>{!p.configured&&<small>Configura una contraseña para habilitar el acceso.</small>}<button className="admin-subtle" onClick={()=>{setError('');setDraft({...p,password:'',repeat:''});}}><KeyRound size={16}/>Cambiar contraseña</button></article>)}</div><Dialog open={!!draft} onOpenChange={o=>{if(!o&&!busy)setDraft(null);}}><DialogContent className="admin-dialog"><DialogTitle>{draft?.id?'Cambiar contraseña':'Nuevo usuario'}</DialogTitle><DialogDescription>{draft?.id?'Se invalidan las sesiones anteriores de esta cuenta. Si es tu propia cuenta, deberás volver a ingresar.':'El nombre identifica al trabajador. Para ingresar se selecciona el rol y se escribe la contraseña, sin correo.'}</DialogDescription>{draft&&<form className="admin-form" onSubmit={save}>{!draft.id&&<><label>Nombre de usuario<input required pattern="[a-zA-Z0-9._-]{3,64}" minLength={3} maxLength={64} value={draft.username} onChange={e=>setDraft({...draft,username:e.target.value})}/></label><label>Rol<select value={draft.role} onChange={e=>setDraft({...draft,role:e.target.value})}>{Object.entries(roles).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label></>}<label>Nueva contraseña<input type="password" required autoComplete="new-password" minLength={14} maxLength={128} value={draft.password} onChange={e=>setDraft({...draft,password:e.target.value})}/></label><label>Repite la contraseña<input type="password" required autoComplete="new-password" minLength={14} maxLength={128} value={draft.repeat} onChange={e=>setDraft({...draft,repeat:e.target.value})}/></label><small>De 14 a 128 caracteres. Elige una frase propia y única para este rol.</small>{error&&<p role="alert">{error}</p>}<div className="admin-form-actions"><button type="button" className="admin-subtle" disabled={busy} onClick={()=>{setDraft(null);setError('');}}>Cancelar</button><button className="admin-primary" disabled={busy}>Guardar</button></div></form>}</DialogContent></Dialog></>;
}
