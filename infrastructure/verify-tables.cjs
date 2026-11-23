const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { PNG } = require('pngjs');
const jsQR = require('jsqr');
require('dotenv').config({path:path.join(__dirname,'../.env'),quiet:true});
const base='http://127.0.0.1:'+(process.env.PORT||3000)+'/api';
async function api(endpoint, method='GET', body, admin=true) {
  const response=await fetch(base+endpoint,{method,signal:AbortSignal.timeout(15000),headers:{...(admin?{Authorization:'Bearer '+process.env.TABLE_ADMIN_API_KEY}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  return {status:response.status,body:await response.json()};
}
async function main() {
  const index=JSON.parse(fs.readFileSync(path.join(__dirname,'../qr-exports/index.json'),'utf8'));
  const tables=(await api('/admin/tables')).body.data;
  assert.equal(tables.filter(table=>table.number<=10).length,10);
  for(const entry of index.tables) {
    const directory=path.join(__dirname,'../qr-exports');
    const png=PNG.sync.read(fs.readFileSync(path.join(directory,entry.png)));
    assert.equal(jsQR(new Uint8ClampedArray(png.data),png.width,png.height)?.data,entry.url);
    assert.equal(fs.readFileSync(path.join(directory,entry.pdf)).subarray(0,5).toString(),'%PDF-');
    const response=await api('/tables/resolve','POST',{token:new URLSearchParams(new URL(entry.url).hash.slice(1)).get('qr')},false);
    assert.equal(response.status,200); assert.equal(response.body.table.number,entry.number);
    assert.equal(response.body.table.capacity,entry.number<=7?4:8);
    assert.equal(response.body.orderingEnabled,false);
  }
  assert.equal((await api('/admin/tables','GET',undefined,false)).status,401);
  assert.equal((await api('/tables/resolve','POST',{token:'a'.repeat(64)},false)).status,404);
  const table=tables.find(table=>table.number===1);
  assert.ok(!table.sessions.some(session=>session.status==='OPEN'),'No se prueba sobre una sesión ya abierta');
  const opened=await api('/admin/tables/'+table.id+'/sessions','POST'); assert.equal(opened.status,201);
  const entry=index.tables.find(row=>row.number===1);
  const token=new URLSearchParams(new URL(entry.url).hash.slice(1)).get('qr');
  try { assert.equal((await api('/tables/resolve','POST',{token},false)).body.session.status,'OPEN'); }
  finally { assert.equal((await api(`/admin/tables/${table.id}/sessions/${opened.body.id}/close`,'POST')).status,200); }
  assert.equal((await api('/tables/resolve','POST',{token},false)).body.session.status,'CLOSED');
  console.log('Verificación real: 10 mesas, 10 PNG decodificados y 10 PDF, capacidades 4/8, sesión abierta/cerrada, QR inválido y administración protegida correctos. Pedidos deshabilitados.');
}
main().catch(()=>{console.error('Falló una verificación de mesas; no se imprimen claves ni tokens.');process.exitCode=1;});
