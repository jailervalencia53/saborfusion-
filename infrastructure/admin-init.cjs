// Inicialización local interactiva: nunca imprime ni persiste la contraseña.
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { hashPassword } = require('../packages/admin-security/password.cjs');
const file = path.resolve(__dirname, '../.env');
function hidden(prompt) {
  if (!process.stdin.isTTY) throw Error('Ejecuta este comando en una terminal interactiva.');
  return new Promise((resolve, reject) => {
    let value = ''; process.stdout.write(prompt); readline.emitKeypressEvents(process.stdin); process.stdin.setRawMode(true); process.stdin.resume();
    const finish = () => { process.stdin.setRawMode(false); process.stdin.removeListener('keypress', onKey); process.stdin.pause(); process.stdout.write('\n'); };
    function onKey(text, key) {
      if (key?.ctrl && key.name === 'c') { finish(); reject(Error('Cancelado.')); }
      else if (key?.name === 'return') { finish(); resolve(value); }
      else if (key?.name === 'backspace') value = value.slice(0, -1);
      else if (text && !key?.ctrl && !/[\r\n\x00-\x1f]/.test(text)) value += text;
    }
    process.stdin.on('keypress', onKey);
  });
}
async function main() {
  let content = fs.readFileSync(file, 'utf8');
  if (/^ADMIN_PASSWORD_HASH=.+$/m.test(content) && !process.argv.includes('--replace')) throw Error('Ya existe una cuenta. Usa --replace explícitamente para cambiarla e invalidar sus sesiones.');
  const username = process.argv.find(value => value.startsWith('--username='))?.slice(11) || 'admin';
  if (!/^[a-zA-Z0-9._-]{3,64}$/.test(username)) throw Error('Nombre de usuario inválido.');
  const password = await hidden('Nueva contraseña (14–128 caracteres, oculta): ');
  if (password !== await hidden('Repite la contraseña: ')) throw Error('Las contraseñas no coinciden.');
  const hash = await hashPassword(password);
  for (const [key, value] of Object.entries({ ADMIN_USERNAME: username, ADMIN_PASSWORD_HASH: "'" + hash + "'", MENU_ADMIN_ENABLED:'true', TABLE_ADMIN_ENABLED:'true' })) {
    content = new RegExp('^' + key + '=.*$', 'm').test(content) ? content.replace(new RegExp('^' + key + '=.*$', 'm'), () => key + '=' + value) : content + '\n' + key + '=' + value + '\n';
  }
  fs.writeFileSync(file, content, { mode: 0o600 });
  console.log('Cuenta preparada. Solo se guardó el hash. Recrea api-gateway para aplicar la configuración.');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
