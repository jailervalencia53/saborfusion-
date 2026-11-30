// Local interactive setup. Plaintext passwords are never printed or written to disk.
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { spawnSync } = require('node:child_process');
const { hashPassword } = require('../packages/admin-security/password.cjs');
const roles = { mozo: 'WAITER_PASSWORD_HASH', cocina: 'KITCHEN_PASSWORD_HASH', administrador: 'ADMIN_PASSWORD_HASH', caja: 'CASHIER_PASSWORD_HASH' };

function hidden(prompt) {
  if (!process.stdin.isTTY) throw Error('Ejecuta este comando en una terminal interactiva del servidor.');
  return new Promise((resolve, reject) => {
    let value = '';
    process.stdout.write(prompt);
    readline.emitKeypressEvents(process.stdin);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    const finish = () => {
      process.stdin.setRawMode(false); process.stdin.removeListener('keypress', onKey);
      process.stdin.pause(); process.stdout.write('\n');
    };
    function onKey(text, key) {
      if (key?.ctrl && key.name === 'c') { finish(); reject(Error('Cancelado; no se guardaron cambios.')); }
      else if (key?.name === 'return') { finish(); resolve(value); }
      else if (key?.name === 'backspace') value = value.slice(0, -1);
      else if (text && !key?.ctrl && !/[\r\n\x00-\x1f]/.test(text)) value += text;
    }
    process.stdin.on('keypress', onKey);
  });
}
function setValue(content, key, value) {
  const pattern = new RegExp('^' + key + '=.*$', 'm');
  return pattern.test(content) ? content.replace(pattern, () => key + '=' + value) : content + '\n' + key + '=' + value + '\n';
}
async function main() {
  const file = path.resolve(__dirname, '../.env');
  let content = fs.readFileSync(file, 'utf8');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const selection = await new Promise(resolve => rl.question('Configurar clave: 1 Mozo · 2 Cocina · 3 Administrador · 4 Todos · 5 Caja: ', resolve));
  rl.close();
  const selected = { '1': ['mozo'], '2': ['cocina'], '3': ['administrador'], '4': Object.keys(roles), '5': ['caja'] }[String(selection).trim()];
  if (!selected) throw Error('Selecciona 1, 2, 3, 4 o 5. No se guardaron cambios.');
  for (const role of selected) {
    console.log('\n' + role.toUpperCase() + ': elige una frase de 14 a 128 caracteres. No necesitas copiar ningún hash.');
    const password = await hidden('Nueva contraseña (oculta): ');
    if (password !== await hidden('Repite la contraseña: ')) throw Error('Las contraseñas no coinciden. No se guardaron cambios.');
    const hash = await hashPassword(password);
    content = setValue(content, roles[role], "'" + hash + "'");
    if (role === 'administrador') {
      content = setValue(content, 'MENU_ADMIN_ENABLED', 'true');
      content = setValue(content, 'TABLE_ADMIN_ENABLED', 'true');
    }
  }
  fs.writeFileSync(file, content, { mode: 0o600 });
  console.log('\nContraseñas guardadas como hashes. Aplicando configuración al Gateway…');
  const result = spawnSync('docker', ['compose', 'up', '-d', '--no-deps', '--no-build', '--wait', '--wait-timeout', '180', 'api-gateway'], { cwd: path.dirname(file), stdio: 'inherit', windowsHide: true });
  if (result.error || result.status !== 0) {
    console.log('Los hashes se guardaron. Para aplicarlos cuando Docker esté disponible, ejecuta:\ndocker compose up -d --no-deps --no-build --wait --wait-timeout 180 api-gateway');
    process.exitCode = 1;
  } else console.log('Listo. Abre /personal y entra con tu rol y contraseña. Cierra los accesos de mozo/cocina ya abiertos para usar la nueva clave; sus sesiones anteriores conservan su vencimiento original.');
}
module.exports = { setValue };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
