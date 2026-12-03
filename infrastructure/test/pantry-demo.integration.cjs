const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {Client}=require('pg');
const {load}=require('../pantry-demo.cjs');
let db;
before(async()=>{
 if(process.env.PANTRY_DEMO_INTEGRATION!=='1'||!process.env.MENU_DB_NAME?.endsWith('_test'))throw Error('Integration requires an isolated _test database.');
 db=new Client({host:process.env.MENU_DB_HOST,port:5432,user:process.env.MENU_DB_USER,database:process.env.MENU_DB_NAME});
 await db.connect();
 for(const name of ['Chicha Morada','Coca Cola','Inca Kola'])await db.query('INSERT INTO "Product" (id,"categoryId",name,description,price,available,"preparationMinutes","createdAt","updatedAt") SELECT $1,"categoryId",$2,\'Bebida de prueba\',3,true,1,now(),now() FROM "Product" LIMIT 1',[randomUUID(),name]);
});
after(async()=>{await db?.end();});
async function snapshot(){const result={};for(const [table,order]of [['Product','id'],['Ingredient','id'],['ProductRecipe','"productId"'],['ProductIngredient','"productId","ingredientId"']])result[table]=(await db.query('SELECT row_to_json(t) AS value FROM "'+table+'" t ORDER BY '+order)).rows;return result;}

test('dry run predicts stocks and recipes without writing anything',async()=>{
 const before=await snapshot();const result=await load(db);
 assert.equal(result.ingredientsAdded,56);assert.equal(result.recipesAdded,15);
 assert.deepEqual(await snapshot(),before);
});
test('loads the full inventory and all dishes/beverages while preserving products',async()=>{
 const before=(await snapshot()).Product;
 const result=await load(db,{apply:true});
 assert.equal(result.ingredientsAdded,56);assert.equal(result.recipesAdded,15);
 assert.deepEqual(result.totals,{ingredients:56,low_stock:14,empty_stock:0,products:15,linkedProducts:15});
 assert.deepEqual((await snapshot()).Product,before);
 assert.deepEqual(result.productsWithoutDemoRecipe,[]);
});
test('repeated imports preserve quantities and manually edited recipes',async()=>{
 await db.query('UPDATE "Ingredient" SET quantity=123.456,version=version+1,"updatedAt"=now() WHERE name=\'Papa\'');
 const recipe=(await db.query('SELECT "productId" FROM "ProductRecipe" ORDER BY "productId" LIMIT 1')).rows[0].productId;
 await db.query('UPDATE "ProductRecipe" SET version=version+1 WHERE "productId"=$1',[recipe]);
 const before=await snapshot();const result=await load(db,{apply:true});
 assert.equal(result.ingredientsAdded,0);assert.equal(result.recipesAdded,0);assert.equal(result.unregisteredQuantitiesInitialized,0);
 assert.deepEqual(await snapshot(),before);
});
test('initializes only missing quantities and retains a configured warning threshold',async()=>{
 await db.query('UPDATE "Ingredient" SET quantity=NULL,"lowStockThreshold"=2,version=6 WHERE name=\'Papa\'');
 const result=await load(db,{apply:true});
 assert.equal(result.unregisteredQuantitiesInitialized,1);
 const ingredient=(await db.query('SELECT quantity,"lowStockThreshold",version FROM "Ingredient" WHERE name=\'Papa\'')).rows[0];
 assert.deepEqual(ingredient,{quantity:'35.000',lowStockThreshold:'2.000',version:7});
});
test('a late unit conflict rolls back all inserts in the transaction',async()=>{
 // These tables exist ONLY in the isolated, disposable _test database.
 await db.query('TRUNCATE "ProductIngredient","ProductRecipe","Ingredient"');
 await db.query('INSERT INTO "Ingredient" (id,name,unit,quantity,"lowStockThreshold",version,"updatedAt") VALUES ($1,\'Huevo\',\'L\',5,1,0,now())',[randomUUID()]);
 const before=await snapshot();
 await assert.rejects(load(db,{apply:true}),/Unidad diferente/);
 assert.deepEqual(await snapshot(),before);
});
