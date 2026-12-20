import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await derive(password, salt, 64, options);
  return `${salt}:${key.toString('hex')}`;
}

export async function checkPassword(password, record) {
  const [salt, hex] = record.split(':');
  const expected = Buffer.from(hex, 'hex');
  const key = await derive(password, salt, 64, options);
  return timingSafeEqual(key, expected);
}

export async function adminPasswordHash(username, password) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,63}$/.test(username)) {
    throw new Error('Choose a username of 3–64 letters, digits, dots, underscores, or hyphens.');
  }
  if (password.length < 16 || password.length > 128) {
    throw new Error('Set an admin password of 16–128 characters.');
  }
  return hashPassword(password);
}
