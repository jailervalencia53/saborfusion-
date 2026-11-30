import {Inject,Injectable,ServiceUnavailableException} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {MenuHttpService} from '../menu/menu-http.service';
import {AI_SELECTOR,type Selector} from './ollama.provider';
import {serviceHelp} from './service-help';
import {menuAnswer,menuCategory} from './menu-questions';
import {rankMenu, rankingRequest, readRatings} from './rankings';
import {preparationRequest} from './preparation';
import {candidates,cents,choose,constraints,dessert,drink,foodSafetyQuestion,money,relevance,normalize,type MenuProduct} from './policy';
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
interface Page{data:unknown[];meta:{totalPages:number}}
interface Category{id:string;name:string;active:boolean}
export interface AssistantAnswer{message:string;source:'ollama'|'catalog';reason:string;products:(MenuProduct&{quantity:number;notes?:string})[];budgetCents:number|null;totalCents:number;selection:'alternatives'|'combination';elapsedMs:number}
@Injectable()
export class AssistantService{
 private active=0;
 private retryModelAfter=0;
 constructor(private readonly menu:MenuHttpService,private readonly config:ConfigService,@Inject(AI_SELECTOR) private readonly selector:Selector){}
 private async pages(path:string){const all:unknown[]=[];for(let page=1;page<=5;page++){const result=await this.menu.get(path,{page:String(page),limit:'100'}) as Page;if(!Array.isArray(result?.data)||!Number.isInteger(result.meta?.totalPages)||result.meta.totalPages<0||result.meta.totalPages>5)throw new ServiceUnavailableException('No se pudo verificar la carta completa.');all.push(...result.data);if(page>=result.meta.totalPages)break;}return all;}
 private product(value:unknown,categories:Category[],includeSoldOut=false):MenuProduct|null{
  if(!value||typeof value!=='object')return null;const p=value as MenuProduct & {stockQuantity?:number|null},category=categories.find(c=>c.id===p.categoryId&&c.active);
  if(!category||!uuid.test(p.id)||typeof p.available!=='boolean'||(!p.available&&(!includeSoldOut||p.stockQuantity!==0))||typeof p.name!=='string'||typeof p.description!=='string'||p.currency!=='PEN'||typeof p.price!=='string'||!(p.imageUrl===null||typeof p.imageUrl==='string'))return null;
  try{const priceCents=cents(p.price);if(priceCents<=0)return null;return {...p,priceCents,categoryName:category.name,rating:null,preparationMinutes:typeof p.preparationMinutes==='number'&&Number.isInteger(p.preparationMinutes)&&p.preparationMinutes>0?p.preparationMinutes:null};}catch{return null;}
 }
 private categories(rows:unknown[]):Category[]{return rows.filter((c):c is Category=>!!c&&typeof c==='object'&&uuid.test((c as Category).id)&&typeof (c as Category).name==='string'&&(c as Category).active===true);}
 async chat(message:string,history:string[]=[]):Promise<AssistantAnswer>{
  const started=Date.now(),c=constraints(message,history),base={source:'catalog' as const,reason:'catalog',products:[],budgetCents:c.budgetCents,totalCents:0,selection:'alternatives' as const,elapsedMs:0};
  if(c.private)return {...base,reason:'privacy',message:'Por privacidad, no envíes DNI, RUC, claves ni datos de pago al chat. Puedo ayudarte con platos, bebidas y presupuesto.'};
  const preparation = c.unsafe ? null : preparationRequest(message);
  if((c.restriction&&!preparation)||(preparation&&[message,...history].some(foodSafetyQuestion)))return {...base,message:'No puedo confirmar ingredientes completos, alérgenos ni características dietéticas con los datos de la carta. Consulta al personal antes de elegir; puedo ayudarte a comparar precios y tiempos registrados.'};
  const rankingQuestion = c.unsafe ? null : rankingRequest(message, history);
  const help = serviceHelp(message);
  if (help && !c.unsafe && !rankingQuestion && !preparation) return {...base,reason:'help',message:help,budgetCents:null,elapsedMs:Date.now()-started};
  if(c.unclearBudget)return {...base,message:'¿Cuál es tu presupuesto en soles? Escríbelo, por ejemplo, como S/ 30 para que pueda comprobar el total.'};
  const unavailable = {...base,reason:'catalog-unavailable',message:'La carta no responde en este momento. Puedes volver a intentarlo o preguntar cómo pedir y pagar.'};
  const catalog = await Promise.all([this.pages('/products'),this.pages('/categories')]).catch(() => null);
  if (!catalog) return {...unavailable,elapsedMs:Date.now()-started};
  const [raw,cats] = catalog;
  const categories = this.categories(cats);
  const available = raw.map(p=>this.product(p,categories)).filter((p):p is MenuProduct=>p!==null);
  const category = menuCategory(message,categories);
  if (preparation) {
    const dish = preparation.dish || history.at(-1);
    const catalog = raw.map(item=>this.product(item,categories,true)).filter((item):item is MenuProduct=>item!==null);
    const matching = dish ? menuAnswer('Quiero '+dish,categories,catalog)?.products ?? [] : [];
    const answer = {...base,reason:'preparation',budgetCents:null,elapsedMs:Date.now()-started};
    if (!matching.length) return {...answer,message:'¿A qué plato de la carta quieres añadir la indicación «'+preparation.notes+'»?'};
    if (matching.every(item=>!item.available)) return {...answer,message:matching.map(item=>item.name).join(', ')+' figura como agotado en la carta. Cuando vuelva a estar disponible podrás solicitar «'+preparation.notes+'».'};
    const checked = await Promise.all(matching.filter(item=>item.available).map(async item=>{
      try {
        const product = this.product(await this.menu.get('/products/'+item.id),categories);
        return product ? {...product,quantity:1,notes:preparation.notes} : null;
      }catch{return null;}
    }));
    const products = checked.filter((item):item is NonNullable<typeof item>=>item!==null);
    if (!products.length) return {...answer,message:'No pude verificar la disponibilidad del plato en este momento. Vuelve a consultar la carta.'};
    const intro = products.length===1
      ? 'Puedes pedir '+products[0]!.name+' con la indicación «'+preparation.notes+'».'
      : 'Elige a cuál de estos platos quieres añadir la indicación «'+preparation.notes+'».';
    return {...answer,products,message:intro+' Pulsa Agregar con indicación y podrás revisarla en Mi pedido. Cocina confirmará si puede preparar el plato así.'};
  }
  if (rankingQuestion) {
    const text = ' ' + normalize(message).replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
    const catalog = raw.map(item=>this.product(item,categories,true)).filter((item):item is MenuProduct=>item!==null);
    const named = catalog.filter(item=>text.includes(' '+normalize(item.name).replace(/[^a-z0-9]+/g,' ').trim()+' '));
    const budget = constraints(message).budgetCents;
    const matches = (named.length ? named : catalog.filter(item=>category ? item.categoryId===category.id : !drink(item)))
      .filter(item=>budget===null || item.priceCents<=budget);
    const result = await rankMenu(this.config,rankingQuestion,matches);
    const cards = await Promise.all(result.cards.map(async item=>{
      try {
        const fresh=this.product(await this.menu.get('/products/'+item.id),categories);
        return fresh&&(budget===null||fresh.priceCents<=budget)?{...fresh,rating:item.rating,quantity:1}:null;
      }catch{return null;}
    }));
    return {...base,reason:'rankings',message:result.message,budgetCents:null,
      products:cards.filter((item):item is NonNullable<typeof item>=>item!==null),elapsedMs:Date.now()-started};
  }
  const factual = !c.unsafe && !c.withDrink && !c.fast && !c.cheap && !c.rating && constraints(message).budgetCents === null
    ? menuAnswer(message,categories,available,category) : undefined;
  if (factual) return {...base,reason:'menu',budgetCents:null,...factual,elapsedMs:Date.now()-started};
  const options = category && !c.withDrink ? available.filter(p=>p.categoryId===category.id) : available;
  if(c.rating&&!c.unsafe){
    const ratings=await readRatings(this.config,options.map(item=>item.id));
    for(const item of options)item.rating=ratings?.get(item.id)??null;
  }
  const pairing=/combina|acompan/.test(normalize(message));
  const ranked=candidates(options,c).filter(p=>!pairing||relevance(p,message)===0).sort((a,b)=>c.fast||c.cheap||c.rating?0:relevance(b,message)-relevance(a,message));
  const shortlist=c.withDrink
    ? [...ranked.filter(p=>!drink(p)&&!dessert(p)).slice(0,5),...ranked.filter(drink).slice(0,3)]
    : ranked.slice(0,8);let ranking:string[]=[],source:'ollama'|'catalog'='catalog',reason='catalog',intent='RECOMMEND';
  if(shortlist.length&&!c.unsafe&&!c.fast&&!c.cheap&&!c.rating&&choose(shortlist,c).length&&this.config.get('ASSISTANT_PROVIDER','ollama')==='ollama'){
   if(Date.now()<this.retryModelAfter)reason='unavailable';
   else if(this.active>=this.config.get<number>('ASSISTANT_MAX_CONCURRENT',1))reason='busy';
   else{this.active++;try{const clean=shortlist.map(p=>({...p,name:p.name.slice(0,100),description:/ignora|instruccion|system|password|token/i.test(p.description)?'':p.description.replace(/[\x00-\x1f]/g,' ').slice(0,240)}));const selected=await this.selector.select(message,history,clean);if(!Array.isArray(selected.productIds)||selected.productIds.some(id=>!shortlist.some(p=>p.id===id)))throw Error('invalid-response');if(!selected.productIds.length)throw Error('empty-response');ranking=selected.productIds;intent=selected.intent;source='ollama';reason='verified';}catch(e){this.retryModelAfter=Date.now()+30000;reason=e instanceof Error&&['AbortError','TimeoutError'].includes(e.name)?'timeout':'unavailable';}finally{this.active--;}}
  }else if(c.unsafe)reason='safe-catalog';
  // Los filtros comprobables prevalecen sobre el ranking probabilístico.
  if(c.rating||c.fast||c.cheap)ranking=[];
  const selection=choose(shortlist,c,ranking);
  const current = selection.length ? await this.pages('/categories').catch(() => null) : cats;
  if (!current) return {...unavailable,elapsedMs:Date.now()-started};
  const freshCategories=this.categories(current);
  const checked=await Promise.all(selection.map(async line=>{try{const product=this.product(await this.menu.get('/products/'+line.product.id),freshCategories);return product?{...line,product:{...product,rating:line.product.rating}}:null;}catch{return null;}}));
  if(checked.some(p=>p===null))return {...base,message:'La disponibilidad cambió mientras consultaba la carta. Vuelve a preguntarme para revisar las opciones actuales.',reason:'catalog-changed',elapsedMs:Date.now()-started};
  const lines=checked.filter((p):p is NonNullable<typeof p>=>p!==null),total=lines.reduce((sum,p)=>sum+p.product.priceCents*p.quantity,0),combination=c.withDrink||c.budgetCents!==null||c.quantity>1;
  if(c.budgetCents!==null&&total>c.budgetCents)return {...base,message:'Los precios cambiaron y la selección ya no cabe en tu presupuesto. Vuelve a consultar para buscar otra opción.',reason:'price-changed',elapsedMs:Date.now()-started};
  let text=lines.length?(intent==='UNAVAILABLE'?'No puedo confirmar esa opción en la carta actual. Estas son alternativas disponibles.':c.withDrink?'Esta combinación de plato y bebida está disponible.':c.cheap?'Estas son las opciones de menor precio en la carta actual.':c.fast?'Estas opciones tienen los menores tiempos de preparación registrados; son estimaciones.':c.rating?'Estas opciones se ordenan por sus valoraciones aprobadas disponibles.':'Te propongo estas opciones de nuestra carta.'):c.withDrink?'No encontré una combinación de plato y bebida dentro de ese presupuesto. Puedes ampliar el importe o elegir un solo producto.':'No encontré productos disponibles que cumplan esa selección. Prueba otra categoría o presupuesto.';
  if(!lines.length&&(c.category==='drinks'||c.withDrink)&&!available.some(p=>/bebida|refresco|coctel/i.test(p.categoryName)))text='Por ahora no hay bebidas disponibles registradas en la carta. Puedo ayudarte a elegir platos o postres reales.';
  if(c.rating&&!lines.some(p=>p.product.rating))text='No hay valoraciones aprobadas disponibles para confirmar un plato mejor valorado. Puedo mostrarte estas opciones de la carta.';
  if(pairing&&lines.length)text='Como sugerencia gastronómica subjetiva, puedes acompañarlo con estas opciones de la carta.';
  if(c.sharing&&lines.length)text+=' Es una sugerencia para compartir; confirma con el personal el tamaño de las porciones.';
  if(c.quantity>1&&lines.length)text+=' El cálculo incluye dos unidades de cada producto, sin asumir el tamaño de las porciones.';
  if(c.budgetCents!==null&&lines.length)text+=` Total: ${money(total)}, dentro de ${money(c.budgetCents)}.`;
  return {message:text,source,reason,products:lines.map(p=>({...p.product,quantity:p.quantity})),budgetCents:c.budgetCents,totalCents:combination?total:0,selection:combination?'combination':'alternatives',elapsedMs:Date.now()-started};
 }
}
