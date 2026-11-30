const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const folder = path.join(root, 'apps/web-client/public/images/platos');
const output = path.join(root, 'apps/web-client/src/generated/dish-images.json');
function normalize(value) { return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, ''); }
function manifest(names) {
  return names.filter(name => /\.(?:webp|jpe?g|png)$/i.test(name)).sort().map(name => ({ name, slug: normalize(name.replace(/\.[^.]+$/, '')), url: '/images/platos/' + encodeURIComponent(name) }));
}
function matches(products, images) {
  return products.filter(product => !product.imageUrl && products.filter(other => normalize(other.name) === normalize(product.name)).length === 1)
    .flatMap(product => { const choices = images.filter(image => image.slug === normalize(product.name)); return choices.length === 1 ? [{ id: product.id, imageUrl: choices[0].url }] : []; });
}
async function sync() {
  const images = manifest(fs.readdirSync(folder).filter(name => fs.statSync(path.join(folder, name)).isFile()));
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(images, null, 2) + '\n');
  console.log(`Manifiesto: ${images.length} fotografías locales. No se renombró ni reemplazó ningún archivo.`);
  if (process.argv.includes('--manifest-only')) return;
  require('dotenv').config({ path: path.join(root, '.env'), quiet: true });
  const base = process.env.IMAGES_MENU_SERVICE_URL || 'http://127.0.0.1:' + (process.env.MENU_PORT || '3001');
  const key = process.env.MENU_ADMIN_API_KEY;
  if (!key) throw Error('No se configuró la clave interna de Menu Service.');
  const headers = { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  const products = []; let pages = 1;
  for (let page = 1; page <= pages; page++) {
    const response = await fetch(base + '/admin/products?limit=100&page=' + page, { headers, redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw Error('No se pudo consultar Menu Service. Debe estar activo y habilitar su administración interna.');
    const listing = await response.json(); products.push(...listing.data); pages = listing.meta.totalPages;
  }
  const candidates = matches(products, images);
  for (const candidate of candidates) {
    const response = await fetch(base + '/admin/products/' + candidate.id + '/image-auto', { method: 'POST', headers, body: JSON.stringify({ imageUrl: candidate.imageUrl }), redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw Error('No se pudo confirmar una asociación. Reintentar es seguro.');
  }
  console.log(`${candidates.length} coincidencias exactas únicas procesadas. Las asociaciones explícitas se conservan; ambigüedades requieren selección manual en /admin.`);
}
module.exports = { normalize, manifest, matches };
if (require.main === module) sync().catch(error => { console.error(error.message);if(process.argv.includes('--optional'))console.log('Manifiesto generado; la asociación en Menu Service queda pendiente de npm run images:sync.');else process.exitCode = 1; });
