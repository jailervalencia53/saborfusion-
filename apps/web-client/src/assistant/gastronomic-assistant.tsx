import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowUpRight,Send,Sparkles,UtensilsCrossed} from 'lucide-react';
import {Dialog,DialogContent,DialogDescription,DialogTitle} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {ProductImage} from '@/components/product-image';
import {useCart,CartFeedback} from '@/cart/cart-context';
import {baseUrl,type Product} from '@/lib/api';
import {formatCents,priceToCents} from '@/lib/money';
import './styles.css';
export interface Answer{message:string;source:'ollama'|'catalog';reason:string;products:(Product&{quantity:number;priceCents:number;rating:{average:number;count:number}|null})[];budgetCents:number|null;totalCents:number;selection:'alternatives'|'combination'}
interface Message{id:number;role:'user'|'assistant';text:string;answer?:Answer}
function valid(value:unknown):value is Answer{
 if(!value||typeof value!=='object')return false;const r=value as Answer;
 return typeof r.message==='string'&&r.message.length<=1800&&['ollama','catalog'].includes(r.source)&&['alternatives','combination'].includes(r.selection)&&Number.isSafeInteger(r.totalCents)&&r.totalCents>=0&&(r.budgetCents===null||Number.isSafeInteger(r.budgetCents)&&r.budgetCents>=0)&&Array.isArray(r.products)&&r.products.length<=4&&r.products.every(p=>{try{return typeof p.id==='string'&&typeof p.name==='string'&&typeof p.description==='string'&&p.available===true&&p.currency==='PEN'&&typeof p.categoryId==='string'&&(p.imageUrl===null||typeof p.imageUrl==='string')&&priceToCents(p.price)===p.priceCents&&Number.isInteger(p.quantity)&&p.quantity>=1&&p.quantity<=2;}catch{return false;}});
}
const quick=[['Económico','Recomiéndame algo económico'],['Algo rápido','Quiero algo que no demore mucho'],['Bebidas','¿Qué bebidas me recomiendas?'],['Postres','Quiero un postre'],['Recomiéndame algo','Recomiéndame algo de la carta']] as const;
export default function GastronomicAssistant({open,onOpenChange,onView}:{open:boolean;onOpenChange:(open:boolean)=>void;onView:(id:string)=>void}){
 const cart=useCart(),[messages,setMessages]=useState<Message[]>([]),[input,setInput]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const history=useRef<string[]>([]),sequence=useRef(0),running=useRef(false),request=useRef<AbortController|null>(null),bottom=useRef<HTMLDivElement|null>(null);
 useEffect(()=>()=>request.current?.abort(),[]);
 useEffect(()=>{if(open)bottom.current?.scrollIntoView?.({behavior:'auto',block:'nearest'});},[messages,busy,open]);
 async function ask(question:string){
  const text=question.trim();if(!text||text.length>600||running.current)return;running.current=true;setBusy(true);setError('');setInput('');setMessages(old=>[...old.slice(-18),{id:++sequence.current,role:'user',text}]);
  const controller=new AbortController();request.current=controller;const timeout=window.setTimeout(()=>controller.abort(),70000);
  try{const response=await fetch(baseUrl+'/assistant/chat',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:text,history:history.current.slice(-4)}),signal:controller.signal});
   const value:unknown=await response.json();if(!response.ok)throw Error(response.status===429?'Has enviado varias consultas seguidas. Espera un momento y vuelve a intentar.':'No pudimos consultar el asistente. La carta y el carrito siguen disponibles.');if(!valid(value))throw Error('La respuesta no se pudo verificar. Inténtalo de nuevo.');
   setMessages(old=>[...old,{id:++sequence.current,role:'assistant',text:value.message,answer:value}]);if(value.reason!=='privacy')history.current=[...history.current,text].slice(-4);
  }catch(cause){if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:'No se pudo consultar el asistente.');else setError('La consulta tardó demasiado. Puedes continuar explorando la carta.');}
  finally{window.clearTimeout(timeout);running.current=false;setBusy(false);}
 }
 function submit(event:FormEvent){event.preventDefault();void ask(input);}
 return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="assistant-dialog"><header className="assistant-heading"><span className="assistant-mark"><UtensilsCrossed size={23}/></span><div><span className="assistant-eyebrow">A tu gusto, de nuestra carta</span><DialogTitle>Asistente Saborfusión</DialogTitle><DialogDescription>Cuéntame qué se te antoja y cuánto deseas gastar.</DialogDescription></div></header>
 <div className="assistant-conversation" role="log" aria-label="Conversación gastronómica" aria-live="polite" aria-relevant="additions"><div className="assistant-welcome"><Sparkles size={21}/><h3>Tu próximo favorito<br/><em>empieza aquí.</em></h3><p>Te ayudo a elegir entre nuestros platos, bebidas y postres disponibles. Puedes decirme tu presupuesto.</p></div>
 {messages.map(message=><div key={message.id} className={'assistant-message '+message.role}><p>{message.text}</p>{message.answer&&<><small className="assistant-source">{message.answer.source==='ollama'?'IA local · Carta verificada':'Sugerencia de la carta · Modo básico'}</small>{message.answer.products.length>0&&<div className="assistant-products">{message.answer.products.map(product=><article className="assistant-product" key={product.id}><ProductImage src={product.imageUrl} name={product.name}/><div className="assistant-product-content"><small>Disponible{product.quantity>1?` · ${product.quantity} unidades sugeridas`:''}</small><h4>{product.name}</h4><strong>{formatCents(product.priceCents)}<span> por unidad</span></strong>{product.preparationMinutes&&<p>{product.preparationMinutes} min aprox.</p>}{product.rating&&<p>{product.rating.average.toLocaleString('es-PE')} / 5 · {product.rating.count} valoraciones</p>}<div className="assistant-product-actions"><Button variant="ghost" onClick={()=>onView(product.id)} aria-label={'Ver '+product.name}>Ver plato<ArrowUpRight size={14}/></Button><Button disabled={cart.locked||cart.addingIds.includes(product.id)} onClick={()=>void cart.add(product)} aria-label={'Agregar '+product.name+' al carrito'}>{cart.addingIds.includes(product.id)?'Verificando…':'Agregar al carrito'}</Button></div><small>El botón agrega una unidad.</small></div></article>)}</div>}{message.answer.selection==='combination'&&message.answer.products.length>0&&<p className="assistant-total"><span>Total de la sugerencia</span><strong>{formatCents(message.answer.totalCents)}</strong></p>}</>}</div>)}
 {busy&&<p role="status" className="assistant-thinking"><i/><i/><i/>Buscando en nuestra carta…</p>}{error&&<p role="alert" className="assistant-error">{error}</p>}<div ref={bottom}/></div>
 <footer className="assistant-compose"><div className="assistant-quick" aria-label="Sugerencias rápidas">{quick.map(([label,question])=><button key={label} disabled={busy} onClick={()=>void ask(question)}>{label}</button>)}</div><form onSubmit={submit}><label className="sr-only" htmlFor="assistant-question">Tu pregunta gastronómica</label><textarea id="assistant-question" maxLength={600} rows={2} value={input} onChange={event=>setInput(event.target.value)} placeholder="Tengo S/ 50, ¿qué me recomiendas?"/><Button type="submit" disabled={busy||!input.trim()} aria-label="Enviar pregunta"><Send size={18}/></Button></form><CartFeedback/><small>No compartas datos personales ni de pago. Las sugerencias no confirman ingredientes ni alérgenos.</small></footer>
 </DialogContent></Dialog>;
}
