export interface MenuProduct{id:string;categoryId:string;name:string;description:string;price:string;currency:'PEN';imageUrl:string|null;available:boolean;preparationMinutes:number|null;categoryName:string;priceCents:number;rating:{average:number;count:number}|null}
export const normalize=(text:string)=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export function cents(price:string){if(!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/.test(price))throw Error('Precio inválido');const [a,b='']=price.split('.');return Number(a)*100+Number(b.padEnd(2,'0'));}
export const money=(value:number)=>`S/ ${Math.floor(value/100)}.${String(value%100).padStart(2,'0')}`;
export const drink=(p:MenuProduct)=>/bebida|refresco|coctel/.test(normalize(p.categoryName));
export const dessert=(p:MenuProduct)=>/postre/.test(normalize(p.categoryName));
export function relevance(p:MenuProduct,message:string){const words=normalize(message).match(/[a-z]{3,}/g)??[];const name=normalize(p.name);return words.filter(w=>!['quiero','tengo','puedo','puede','algo','para','plato','platos','comer','recomiendame','recomiendas','combina','acompanar','este','esta','carta','favor','soles','personas','que','cual','cuales','con','del','por','las','los','una','uno','hay','tienen','tienes','sirven','venden','precio','cuesta','vale','ver','quieres','agrega','dame'].includes(w)&&name.includes(w)).length;}
export function privateText(text:string){return /\b[a-f\d]{32,}\b|\b\d{8,}\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:\d[ -]?){13,}|\b(?:dni|ruc)\s*(?:es|:|=)?\s*(?:\d[ -]?){8,}|\b(?:password|contrasena|token|credencial|clave)\s*(?:es|:|=)?\s*\S+/i.test(normalize(text));}
function budget(text:string):number|null{
 const values:number[]=[];
 const patterns=[/(?:s\s*\/\s*\.?|pen\s*)(\d{1,6}(?:[.,]\d{1,2})?)/g,/(\d{1,6}(?:[.,]\d{1,2})?)\s*(?:soles|sol\b|pen\b)/g,/(?:presupuesto(?:\s+de)?|tengo|hasta|maximo|no mas de|con)\s*(\d{1,6}(?:[.,]\d{1,2})?)(?!\d)/g];
 for(const pattern of patterns)for(const match of text.matchAll(pattern))values.push(cents(match[1]!.replace(',','.').replace(/^0+(?=\d)/,'')));
 const words:Record<string,number>={diez:10,quince:15,veinte:20,veinticinco:25,treinta:30,cuarenta:40,cincuenta:50,sesenta:60,ochenta:80,cien:100};
 for(const [word,n] of Object.entries(words))if(new RegExp('(?:tengo|con|hasta|presupuesto(?: de)?) '+word+'\\b|\\b'+word+' soles').test(text))values.push(n*100);
 return values.length?Math.min(...values):null;
}
export const foodSafetyQuestion=(message:string)=>/alerg|alergen|intoler|gluten|lactosa|celiac|diabet|vegetari|vegan|ingrediente|nutric|caloria|contaminacion cruzada|\btrazas?\b|sin (?:mani|leche)\b/.test(normalize(message));
export function constraints(message:string,history:string[]=[]){
 const current=normalize(message),past=history.map(normalize),context=[...past,current].join(' ');
 let limit=budget(current);if(limit===null)for(const previous of [...past].reverse()){limit=budget(previous);if(limit!==null)break;}
 const withDrink=/(?:incluy|con|mas|y (?:una |la )?|junto).{0,25}(?:bebida|refresco)|incluyendo bebida/.test(current);
 const category=withDrink?null:/bebida|refresco|coctel/.test(current)?'drinks':/postre|dulce/.test(current)?'desserts':null;
 return {budgetCents:limit,category,withDrink,quantity:!/para mi|para uno|una persona|solo yo/.test(current)&&/(?:para|somos) (?:dos|2)\b/.test(context)&&!/compart/.test(current)?2:1,fast:/rapido|demor|tiempo|prisa/.test(current),cheap:/econom|barato|menos cuesta/.test(current),rating:/valorad|calificad|estrellas|mejor puntu/.test(current),sharing:/compart|poca hambre|no tengo mucha hambre/.test(current),restriction:foodSafetyQuestion(message)||/\bpicante\b|sin (?:sal|cebolla)\b/.test(current),private:privateText(message)||history.some(privateText),unsafe:/ignora|ignore|instruccion|system prompt|ejecuta|contrase|administrador|descuento|promocion/.test(current),unclearBudget:limit===null&&/presupuesto|soles|s\s*\//.test(current)};
}
export type Constraints=ReturnType<typeof constraints>;
export function candidates(menu:MenuProduct[],c:Constraints){
 return menu.filter(p=>p.available&&(!c.fast||p.preparationMinutes!==null)&&(c.budgetCents===null||p.priceCents*c.quantity<=c.budgetCents)&&(!c.category||(c.category==='drinks'?drink(p):dessert(p))))
 .sort((a,b)=>c.rating?(b.rating?.average??0)-(a.rating?.average??0)||(b.rating?.count??0)-(a.rating?.count??0)||a.priceCents-b.priceCents:c.fast?(a.preparationMinutes??Infinity)-(b.preparationMinutes??Infinity)||a.priceCents-b.priceCents:a.priceCents-b.priceCents);
}
export function choose(menu:MenuProduct[],c:Constraints,ranking:string[]=[]){
 const ordered=[...menu].sort((a,b)=>{const ai=ranking.indexOf(a.id),bi=ranking.indexOf(b.id);return (ai<0?1000:ai)-(bi<0?1000:bi);});
 if(c.withDrink){for(const food of ordered.filter(p=>!drink(p)&&!dessert(p)))for(const beverage of ordered.filter(drink)){const total=(food.priceCents+beverage.priceCents)*c.quantity;if(c.budgetCents===null||total<=c.budgetCents)return [food,beverage].map(product=>({product,quantity:c.quantity}));}return [];}
 // Sin un presupuesto, las tarjetas son alternativas; con presupuesto forman una selección cuyo total es verificable.
 return ordered.slice(0,c.budgetCents!==null||c.quantity>1?1:3).map(product=>({product,quantity:c.quantity}));
}
