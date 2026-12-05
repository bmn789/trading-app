import { MongoClient, type Db } from 'mongodb';

/** MongoDB access. The client is cached on globalThis so serverless invocations and dev HMR reuse one connection. */
const env = (k: string): string | undefined => process.env[k] ?? (import.meta.env as Record<string, string | undefined>)[k];

export type UserDoc = { _id?: unknown; name: string; email: string; phone: string; passwordHash: string; createdAt: Date };
export type SessionDoc = { tokenHash: string; userId: unknown; expiresAt: Date };

type Cache = { db?: Promise<Db> };
const g = globalThis as typeof globalThis & { __mongo?: Cache };
const cache = (g.__mongo ??= {});

export function getDb(): Promise<Db> {
  return (cache.db ??= (async () => {
    const uri = env('MONGODB_URI');
    if (!uri) throw new Error('MONGODB_URI is not set on the server (.env)');
    const client = new MongoClient(uri, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000 });
    try {
      await client.connect();
      const db = client.db(env('MONGODB_DB') || 'trading');
      await Promise.all([
        db.collection('users').createIndex({ email: 1 }, { unique: true }),
        db.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        db.collection('sessions').createIndex({ tokenHash: 1 }, { unique: true }),
        db.collection('paper_accounts').createIndex({ userId: 1 }, { unique: true }),
        db.collection('chart_states').createIndex({ userId: 1 }, { unique: true }),
      ]);
      return db;
    } catch (e) {
      cache.db = undefined; // allow a retry on the next request
      await client.close().catch(() => {});
      throw e;
    }
  })());
}
