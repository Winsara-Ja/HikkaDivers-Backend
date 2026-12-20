import { createApp } from './app.js';
import { openStore } from './store.js';
import { adminPasswordHash } from './passwords.js';

const db = openStore();
const app = createApp({ db });

if (process.env.ADMIN_PASSWORD && !db.prepare('SELECT 1 FROM admin WHERE id = 1').get()) {
  const username = process.env.ADMIN_USERNAME || 'admin';
  const hash = await adminPasswordHash(username, process.env.ADMIN_PASSWORD);
  db.prepare('INSERT INTO admin VALUES (1, ?, ?) ON CONFLICT (id) DO NOTHING').run(username, hash);
}

app.get('/healthz', (_req, res) => res.sendStatus(200));

const port = Number(process.env.PORT || 4175);
const host = process.env.HOST || '127.0.0.1';
const server = app.listen(port, host, () => console.log(`Hikka Divers API listening on port ${port}`));
process.once('SIGTERM', () => server.close(() => db.close()));
