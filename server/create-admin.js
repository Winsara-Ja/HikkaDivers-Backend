import { randomBytes } from 'node:crypto';
import { openStore } from './store.js';
import { adminPasswordHash } from './passwords.js';

const username = process.argv[2] || process.env.ADMIN_USERNAME || 'admin';
const password = process.env.ADMIN_PASSWORD || randomBytes(24).toString('base64url');
const hash = await adminPasswordHash(username, password);
const store = await openStore();
try {
  await store.setAdmin(username, hash);
} finally {
  await store.close();
}

console.log(`Username: ${username}`);
if (!process.env.ADMIN_PASSWORD) console.log(`Password: ${password}`);
