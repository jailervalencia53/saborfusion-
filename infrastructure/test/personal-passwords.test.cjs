const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const dotenv = require('dotenv');
const passwords = require('../../packages/admin-security/password.cjs');
const source = fs.readFileSync(path.resolve(__dirname, '../personal-passwords.cjs'), 'utf8');

async function run(answers, content = 'EXISTING_SECRET=keep\nADMIN_USERNAME=chosen\nWAITER_PASSWORD_HASH=old\n') {
  const input = new EventEmitter(), writes = [], commands = [], output = [];
  input.isTTY = true; input.setRawMode = () => {}; input.pause = () => {};
  input.resume = () => queueMicrotask(() => {
    const answer = answers.shift();
    if (answer === undefined) throw Error('Missing test input');
    for (const char of answer) input.emit('keypress', char, {});
    input.emit('keypress', '\r', { name: 'return' });
  });
  const instance = { exports: {} }, fakeProcess = { stdin: input, stdout: { write: value => output.push(value) }, exitCode: 0 };
  const imports = name => {
    if (name === 'node:fs') return { readFileSync: () => content, writeFileSync: (_file, value) => writes.push(value) };
    if (name === 'node:readline') return { emitKeypressEvents: () => {}, createInterface: () => ({ question: (_prompt, callback) => callback(answers.shift()), close: () => {} }) };
    if (name === 'node:child_process') return { spawnSync: (...args) => { commands.push(args); return { status: 0 }; } };
    if (name.endsWith('password.cjs')) return passwords;
    return require(name);
  };
  imports.main = instance;
  vm.runInNewContext(source, { require: imports, module: instance, __dirname: path.resolve(__dirname, '..'), process: fakeProcess, console: { log: value => output.push(value), error: value => output.push(value) } });
  for (let i = 0; i < 100 && !commands.length && !fakeProcess.exitCode; i++) await new Promise(resolve => setTimeout(resolve, 50));
  return { writes, commands, output: output.join('\n'), code: fakeProcess.exitCode };
}

test('configura los cuatro roles sin imprimir ni guardar texto plano; conserva el resto de .env', async () => {
  const phrase = 'Mi frase elegida de prueba';
  const result = await run(['4', phrase, phrase, phrase, phrase, phrase, phrase, phrase, phrase]);
  assert.equal(result.code, 0); assert.equal(result.writes.length, 1);
  const env = dotenv.parse(result.writes[0]);
  for (const key of ['ADMIN_PASSWORD_HASH', 'WAITER_PASSWORD_HASH', 'KITCHEN_PASSWORD_HASH', 'CASHIER_PASSWORD_HASH']) {
    assert.ok(passwords.validHash(env[key]));
    assert.equal(await passwords.verifyPassword(phrase, env[key]), true);
    assert.ok(result.writes[0].includes(key + "='scrypt$"));
  }
  assert.equal(env.EXISTING_SECRET, 'keep'); assert.equal(env.ADMIN_USERNAME, 'chosen');
  assert.ok(!result.writes[0].includes(phrase)); assert.ok(!result.output.includes(phrase));
  assert.equal(result.commands.length, 1);
  assert.equal(result.commands[0][0], 'docker');
  assert.deepEqual(Array.from(result.commands[0][1]), ['compose', 'up', '-d', '--no-deps', '--no-build', '--wait', '--wait-timeout', '180', 'api-gateway']);
});
test('no escribe cambios si la confirmación no coincide o la contraseña es corta', async () => {
  for (const answers of [['1', 'Una frase larga segura', 'diferente'], ['2', 'corta', 'corta']]) {
    const result = await run(answers); assert.equal(result.code, 1); assert.equal(result.writes.length, 0); assert.equal(result.commands.length, 0);
  }
});
