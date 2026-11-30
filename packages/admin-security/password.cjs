const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const derive = promisify(scrypt);
const pattern = /^scrypt\$131072\$8\$1\$([a-f0-9]{32})\$([a-f0-9]{128})$/;
async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 14 || password.length > 128) throw Error('Usa entre 14 y 128 caracteres.');
  const salt = randomBytes(16).toString('hex');
  const hash = await derive(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
  return `scrypt$131072$8$1$${salt}$${hash.toString('hex')}`;
}
async function verifyPassword(password, stored) {
  const match = pattern.exec(stored || '');
  if (!match || typeof password !== 'string' || password.length > 128) return false;
  const hash = await derive(password, match[1], 64, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
  return timingSafeEqual(hash, Buffer.from(match[2], 'hex'));
}
module.exports = { hashPassword, verifyPassword, validHash: value => pattern.test(value || '') };
