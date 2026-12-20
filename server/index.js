import { createApp } from './app.js';
import { openStore } from './store.js';
import { adminPasswordHash } from './passwords.js';

const store = await openStore();
const app = createApp({ store });

if (process.env.ADMIN_PASSWORD && !(await store.getAdmin())) {
  const username = process.env.ADMIN_USERNAME || 'admin';
  await store.setAdmin(username, await adminPasswordHash(username, process.env.ADMIN_PASSWORD), { onlyIfMissing: true });
}

app.get('/healthz', async (_req, res) => {
  try {
    await store.ping();
    res.sendStatus(200);
  } catch {
    res.sendStatus(503);
  }
});

const port = Number(process.env.PORT || 4175);
const host = process.env.HOST || '127.0.0.1';
const server = app.listen(port, host, () => console.log(`Hikka Divers API listening on port ${port}`));
process.once('SIGTERM', () => server.close(() => store.close()));
