import { randomBytes } from 'node:crypto';
import { openStore } from './store.js';
import { adminPasswordHash } from './passwords.js';

const username = process.argv[2] || process.env.ADMIN_USERNAME || 'admin';
const password = process.env.ADMIN_PASSWORD || randomBytes(24).toString('base64url');
const hash = await adminPasswordHash(username, password);
const db = openStore();
db.exec('BEGIN IMMEDIATE');
try {
  db.prepare(`
    INSERT INTO admin (id, username, password_hash) VALUES (1, ?, ?)
    ON CONFLICT (id) DO UPDATE SET username = excluded.username, password_hash = excluded.password_hash
  `).run(username, hash);
  db.exec('DELETE FROM sessions; COMMIT;');
} finally {
  db.close();
}
console.log(`Username: ${username}`);
if (!process.env.ADMIN_PASSWORD) console.log(`Password: ${password}`);
