const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash,randomBytes}=require('node:crypto');
const {publicBase,keyBytes,seal,unseal,rebase,preserved}=require('./qr-host.cjs');
const base='https://saborfusion-jaile.chilecentral.cloudapp.azure.com/';
function fixture(){const key=randomBytes(32),token=randomBytes(32).toString('hex');const row={id:'table',number:3,capacity:4,active:true,qrActive:false,status:'AVAILABLE',qrTokenHash:createHash('sha256').update(token).digest('hex'),qrArchive:seal('http://192.168.15.127:5173/#qr='+token,key)};return {key,token,row};}
test('changes the public host while preserving the token and all table properties',()=>{
  const {key,token,row}=fixture(),before=JSON.stringify(row),result=rebase(row,base,key);
  assert.equal(result.changed,true);
  const url=new URL(unseal(result.archive,key));
  assert.equal(url.origin,new URL(base).origin);
  assert.equal(new URLSearchParams(url.hash.slice(1)).get('qr'),token);
  assert.equal(JSON.stringify(row),before);
  assert.equal(preserved([row]),preserved([{...row,qrArchive:result.archive}]));
});
test('a repeated run does not change an archive already on Azure',()=>{
  const {key,row}=fixture(),first=rebase(row,base,key);
  assert.equal(rebase({...row,qrArchive:first.archive},base,key).changed,false);
});
test('revoked QR and missing archive are preserved without generating tokens',()=>{
  const {key,row}=fixture();
  assert.equal(rebase({...row,qrTokenHash:null},base,key).changed,false);
  assert.equal(rebase({...row,qrArchive:null},base,key).changed,false);
});
test('rejects wrong hashes, encryption keys and corrupted archives',()=>{
  const {key,row}=fixture();
  assert.throws(()=>rebase({...row,qrTokenHash:'0'.repeat(64)},base,key));
  assert.throws(()=>rebase(row,base,randomBytes(32)));
  assert.throws(()=>rebase({...row,qrArchive:'broken'},base,key));
});
test('requires an HTTPS Azure origin and a valid encryption key',()=>{
  assert.equal(publicBase(base).href,base);
  for(const url of ['http://example.com/','https://evil.com/','https://user:pass@saborfusion-jaile.chilecentral.cloudapp.azure.com/'])assert.throws(()=>publicBase(url));
  assert.throws(()=>keyBytes('invalid'));
  assert.equal(keyBytes('ab'.repeat(32)).length,32);
});
