import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { openStore } from '../store.js';

export const testUri = process.env.TEST_MONGODB_URI;

export function createMongoFixture() {
  if (!testUri) throw new Error('Set TEST_MONGODB_URI to a development MongoDB instance.');
  const database = `hikka_test_${randomUUID().replaceAll('-', '')}`;
  return {
    open: () => openStore({ uri: testUri, database }),
    async drop() {
      const client = new MongoClient(testUri);
      try { await client.db(database).dropDatabase(); }
      finally { await client.close(); }
    },
  };
}
