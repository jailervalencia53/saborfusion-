const {test}=require('node:test');
const assert=require('node:assert/strict');
const {data,normalize,milli,validate}=require('../pantry-demo.cjs');

test('56 positive example stocks, exactly one quarter below the warning threshold',()=>{
 validate(data);
 assert.equal(data.ingredients.length,56);
 assert.equal(data.ingredients.filter(i=>milli(i.quantity)<=milli(i.lowStockThreshold)).length,14);
 assert.ok(data.ingredients.every(i=>milli(i.quantity)>0n));
});
test('precise decimal arithmetic and whole units',()=>{
 assert.equal(milli('0.100')+milli('0.200'),milli('0.300'));
 assert.equal(milli('12'),12000n);
 for(const value of ['1.0001','-1','NaN','1e2','0,1',''])assert.throws(()=>milli(value));
 const invalid=structuredClone(data);invalid.ingredients.find(i=>i.unit==='UNIT').quantity='0.5';
 assert.throws(()=>validate(invalid));
});
test('recipes reference real ingredient definitions and include all 15 product names',()=>{
 assert.equal(data.recipes.length,15);
 const names=new Set(data.recipes.flatMap(r=>r.products.map(normalize)));
 for(const name of ['Chicha Morada','Coca Cola','Inca Kola','Inka Kola','Ceviche clásico','Ají de gallina'])assert.ok(names.has(normalize(name)));
 assert.equal(normalize('  AJÍ DE GALLINA  '),normalize('Ají de gallina'));
 const used=new Set(data.recipes.flatMap(r=>r.ingredients));
 for(const name of ['Detergente para vajilla','Guantes desechables','Envases para llevar'])assert.equal(used.has(name),false);
});
test('rejects duplicate ingredients, unknown recipe references and invalid stocks',()=>{
 const duplicate=structuredClone(data);duplicate.ingredients.push({...duplicate.ingredients[0],name:' PAPA '});assert.throws(()=>validate(duplicate));
 const unknown=structuredClone(data);unknown.recipes[0].ingredients.push('No definido');assert.throws(()=>validate(unknown));
 const empty=structuredClone(data);empty.ingredients[0].quantity='0';assert.throws(()=>validate(empty));
});
