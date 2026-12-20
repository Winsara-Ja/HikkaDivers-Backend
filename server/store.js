import { randomUUID } from 'node:crypto';
import { MongoClient, ServerApiVersion } from 'mongodb';

export async function openStore({
  uri = process.env.MONGODB_URI,
  database = process.env.MONGODB_DB || 'hikka_divers',
} = {}) {
  if (!uri) throw new Error('Set MONGODB_URI in the backend environment.');

  let client;
  try {
    client = new MongoClient(uri, {
      serverApi: ServerApiVersion.v1,
      serverSelectionTimeoutMS: 10_000,
      maxPoolSize: 10,
    });
    await client.connect();
    const db = client.db(database);
    const bookings = db.collection('bookings');
    const admins = db.collection('admins');
    const sessions = db.collection('sessions');
    await Promise.all([
      bookings.createIndex({ createdAt: -1, _id: -1 }),
      sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]);

    const getAdmin = () => admins.findOne({ _id: 'admin' });
    return {
      close: () => client.close(),
      getAdmin,
      async ping() {
        await db.command({ ping: 1 });
      },
      async setAdmin(username, passwordHash, { onlyIfMissing = false } = {}) {
        const admin = { username, passwordHash, revision: randomUUID() };
        const update = onlyIfMissing ? { $setOnInsert: admin } : { $set: admin };
        await admins.updateOne({ _id: 'admin' }, update, { upsert: true });
      },
      async addBooking({ id, ...booking }) {
        await bookings.updateOne({ _id: id }, { $setOnInsert: booking }, { upsert: true });
      },
      async listBookings(offset, limit) {
        const rows = await bookings.find().sort({ createdAt: -1, _id: -1 }).skip(offset).limit(limit).toArray();
        return rows.map(({ _id, ...booking }) => ({ id: _id, ...booking }));
      },
      async addSession(tokenHash, expiresAt, adminRevision) {
        await sessions.insertOne({ _id: tokenHash, expiresAt, adminRevision });
      },
      async hasSession(tokenHash, now) {
        const session = await sessions.findOne({ _id: tokenHash, expiresAt: { $gt: now } });
        return Boolean(session && session.adminRevision === (await getAdmin())?.revision);
      },
      async deleteSession(tokenHash) {
        await sessions.deleteOne({ _id: tokenHash });
      },
    };
  } catch (error) {
    await client?.close();
    throw new Error(`MongoDB setup failed (${error.name}). Check the connection URI, database user permissions, and IP access list.`);
  }
}
