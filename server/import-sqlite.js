import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from './store.js';

const file = process.argv[2];
if (!file || !existsSync(file)) {
  throw new Error('Supply the path to the existing SQLite file.');
}

const legacy = new DatabaseSync(file, { readOnly: true });
try {
  const rows = legacy.prepare(`
    SELECT id, name, email, dive_date AS date, group_size AS groupSize,
      experience, dive_type AS diveType, notes, created_at AS createdAt
    FROM bookings
  `);
  const admin = legacy.prepare('SELECT username, password_hash FROM admin WHERE id = 1').get();
  const store = await openStore();
  try {
    let processed = 0;
    for (const row of rows.iterate()) {
      await store.addBooking({ ...row, createdAt: new Date(row.createdAt) });
      processed++;
    }
    if (admin) {
      await store.setAdmin(admin.username, admin.password_hash, { onlyIfMissing: true });
    }
    console.log(`Processed ${processed} SQLite booking records. Existing MongoDB records were preserved.`);
  } finally {
    await store.close();
  }
} finally {
  legacy.close();
}
