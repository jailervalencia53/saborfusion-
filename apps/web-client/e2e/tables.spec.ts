import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';

test('QR real identifica mesa y sesión sin permitir asignación manual ni pedidos',async ({page},testInfo)=>{
  const index=JSON.parse(readFileSync(resolve(process.cwd(),'../../qr-exports/index.json'),'utf8')) as {tables:{number:number;url:string}[]};
  let qr: {number:number;url:string}|undefined;
  let context: {table:{number:number;label:string;capacity:number};session:{status:string}}|undefined;
  for(const entry of index.tables){
    const response=await page.request.post('/api/tables/resolve',{data:{token:new URLSearchParams(new URL(entry.url).hash.slice(1)).get('qr')}});
    if(response.ok()){qr=entry;context=await response.json() as typeof context;break;}
  }
  if(!qr||!context)throw new Error('Se requiere al menos un QR exportado vigente para esta prueba de lectura');
  expect(qr).toBeTruthy();
  const url=new URL(qr.url); url.searchParams.set('table','10'); url.searchParams.set('sessionId','forged');
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url.toString());
  await expect(page.getByRole('heading',{name:`Mesa ${context.table.label} · ${context.table.capacity} personas`})).toBeVisible();
  await expect(page.getByText(/Para consumir en mesa ·/)).toBeVisible();
  await page.getByRole('link',{name:'CONOCE LA CARTA'}).click();
  expect(new URL(page.url()).hash).toBe(new URL(qr.url).hash);
  await page.getByRole('searchbox').fill('lomo');
  await page.getByRole('button',{name:'Agregar Lomo saltado al carrito'}).click();
  await page.getByRole('button',{name:'Abrir carrito, 1 producto'}).click();
  const drawer=page.getByRole('dialog');
  await expect(drawer.getByRole('button',{name:'Continuar al pago simulado'})).toBeDisabled();
  await expect(drawer.getByLabel('Para consumir en mesa',{exact:true})).toBeChecked();
  await expect(drawer.getByLabel('Para llevar',{exact:true})).toBeDisabled();
  await page.screenshot({path:testInfo.outputPath('mesa-qr.png')});
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Explorar sin mesa'}).click();
  await expect(page.getByRole('region',{name:'Mesa identificada por QR'})).not.toBeVisible();
  await page.goto('/?table=10&sessionId=forged');
  await expect(page.getByRole('heading',{name:'Nuestra carta.'})).toBeVisible();
  await expect(page.getByRole('region',{name:'Mesa identificada por QR'})).not.toBeVisible();
  expect(errors).toEqual([]);
});
