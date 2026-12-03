'use strict';
// Explicit, idempotent demo inventory loader. Never runs as part of app startup.
const {randomUUID,createHash}=require('node:crypto');
const {Client}=require('pg');
const data=require('./pantry-demo-data.json');
const normalize=value=>value.trim().normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('es');
const decimal=/^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/;
function milli(value){
 if(typeof value!=='string'||!decimal.test(value))throw Error('Cantidad decimal inválida.');
 const [whole,fraction='']=value.split('.');return BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
}
function validate(dataset){
 const seen=new Set();
 for(const item of dataset.ingredients){
  const name=normalize(item.name);if(!name||seen.has(name)||!['KG','L','UNIT'].includes(item.unit))throw Error('Insumo inválido o duplicado.');
  if(milli(item.quantity)<=0n||milli(item.lowStockThreshold)<=0n)throw Error('Los valores de demostración deben ser positivos.');
  if(item.unit==='UNIT'&&(milli(item.quantity)%1000n||milli(item.lowStockThreshold)%1000n))throw Error('Las unidades deben ser enteras.');
  seen.add(name);
 }
 const products=new Set();
 for(const recipe of dataset.recipes){
  if(!recipe.ingredients.length||new Set(recipe.ingredients.map(normalize)).size!==recipe.ingredients.length||recipe.ingredients.some(name=>!seen.has(normalize(name))))throw Error('Receta con insumos inválidos.');
  for(const name of recipe.products){if(products.has(normalize(name)))throw Error('Producto repetido en recetas.');products.add(normalize(name));}
 }
}
function digest(rows){return createHash('sha256').update(JSON.stringify(rows)).digest('hex');}
async function load(db,{apply=false,dataset=data}={}){
 validate(dataset);
 let added=0,initialized=0,recipesAdded=0;
 const emptyRecipesPreserved=[];
 const unmatched=[];
 await db.query(apply?'BEGIN ISOLATION LEVEL SERIALIZABLE':'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 try{
  if(apply){await db.query("SET LOCAL lock_timeout='5s'");await db.query("SELECT pg_advisory_xact_lock(hashtext('saborfusion:pantry-demo:v1'))");}
  const productRows=(await db.query('SELECT row_to_json(p) AS value FROM "Product" p ORDER BY id')).rows;
  const before=digest(productRows);
  const saved=(await db.query('SELECT id,name,unit,quantity,"lowStockThreshold",version FROM "Ingredient" ORDER BY name'+(apply?' FOR UPDATE':''))).rows;
  const byName=new Map(saved.map(item=>[normalize(item.name),item]));
  if(byName.size!==saved.length)throw Error('Existen nombres de insumos ambiguos. Revisar antes de cargar.');
  for(const item of dataset.ingredients){
   let existing=byName.get(normalize(item.name));
   if(existing&&existing.unit!==item.unit)throw Error('Unidad diferente para el insumo '+item.name+'. No se aplicaron cambios.');
   if(!existing){
    added++;existing={id:randomUUID(),...item,version:0};
    if(apply)await db.query('INSERT INTO "Ingredient" (id,name,unit,quantity,"lowStockThreshold",version,"updatedAt") VALUES ($1,$2,$3,$4,$5,0,now())',[existing.id,item.name,item.unit,item.quantity,item.lowStockThreshold]);
    byName.set(normalize(item.name),existing);
   }else if(existing.quantity===null){
    initialized++;
    if(apply)await db.query('UPDATE "Ingredient" SET quantity=$1,"lowStockThreshold"=COALESCE("lowStockThreshold",$2),version=version+1,"updatedAt"=now() WHERE id=$3 AND quantity IS NULL',[item.quantity,item.lowStockThreshold,existing.id]);
   }
   // Existing physical quantities, thresholds and later manual edits stay intact.
  }
  const knownRecipes=new Map(dataset.recipes.flatMap(recipe=>recipe.products.map(name=>[normalize(name),recipe])));
  for(const {value:product} of productRows){
   const recipe=knownRecipes.get(normalize(product.name));
   if(!recipe){unmatched.push(product.name);continue;}
   const found=(await db.query('SELECT "productId",version FROM "ProductRecipe" WHERE "productId"=$1',[product.id])).rows[0];
   if(found){
    // Do not overwrite recipes already configured by the operator.
    const count=(await db.query('SELECT count(*)::int AS count FROM "ProductIngredient" WHERE "productId"=$1',[product.id])).rows[0].count;
    if(count===0)emptyRecipesPreserved.push(product.name);
    continue;
   }
   recipesAdded++;
   if(apply){
    await db.query('INSERT INTO "ProductRecipe" ("productId",version) VALUES ($1,1)',[product.id]);
    for(const name of recipe.ingredients)await db.query('INSERT INTO "ProductIngredient" ("productId","ingredientId") VALUES ($1,$2)',[product.id,byName.get(normalize(name)).id]);
   }
  }
  const after=digest((await db.query('SELECT row_to_json(p) AS value FROM "Product" p ORDER BY id')).rows);
  if(after!==before)throw Error('Se alteró el catálogo. Transacción revertida.');
  let totals=null;
  if(apply){
   totals=(await db.query('SELECT count(*)::int AS ingredients, count(*) FILTER (WHERE quantity>0 AND quantity<=COALESCE("lowStockThreshold",CASE WHEN unit=\'UNIT\' THEN 5 ELSE 1 END))::int AS low_stock, count(*) FILTER (WHERE quantity=0)::int AS empty_stock FROM "Ingredient"')).rows[0];
   totals.products=productRows.length;
   totals.linkedProducts=(await db.query('SELECT count(DISTINCT "productId")::int AS count FROM "ProductIngredient"')).rows[0].count;
  }
  await db.query('COMMIT');
  return {mode:apply?'aplicado':'solo consulta',ingredientsAdded:added,unregisteredQuantitiesInitialized:initialized,recipesAdded,
   existingEmptyRecipesPreserved:emptyRecipesPreserved,productsWithoutDemoRecipe:unmatched,totals,productCatalogPreserved:true};
 }catch(error){await db.query('ROLLBACK').catch(()=>{});throw error;}
}
async function main(){
 const db=new Client({host:process.env.MENU_DB_HOST,port:Number(process.env.MENU_DB_PORT||5432),user:process.env.MENU_DB_USER,
  password:process.env.MENU_DB_PASSWORD,database:process.env.MENU_DB_NAME,connectionTimeoutMillis:5000});
 await db.connect();try{console.log(JSON.stringify(await load(db,{apply:process.argv.includes('--apply-demo')}),null,2));}finally{await db.end();}
}
if(require.main===module)main().catch(error=>{console.error('Carga de insumos detenida; cambios revertidos. '+(error.code?'Código '+error.code: error.message));process.exitCode=1;});
module.exports={data,normalize,milli,validate,load};
