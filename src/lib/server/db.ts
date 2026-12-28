import { MongoClient, type Db } from 'mongodb';
import { ENV } from './env';

/** MongoDB access. The client is cached on globalThis so serverless invocations and dev HMR reuse one connection. */

export type UserDoc = { _id?: unknown; name: string; email: string; phone: string; passwordHash: string; createdAt: Date };
export type SessionDoc = { tokenHash: string; userId: unknown; expiresAt: Date };

type Cache = { db?: Promise<Db> };
const g = globalThis as typeof globalThis & { __mongo?: Cache };
const cache = (g.__mongo ??= {});

export function getDb(): Promise<Db> {
  return (cache.db ??= (async () => {
    const uri = ENV.MONGODB_URI;
    if (!uri) throw new Error('MONGODB_URI is not set on the server (.env)');
    const client = new MongoClient(uri, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000, ignoreUndefined: true });
    try {
      await client.connect();
      const db = client.db(ENV.MONGODB_DB);
      return db;
    } catch (e) {
      cache.db = undefined; // allow a retry on the next request
      await client.close().catch(() => {});
      throw e;
    }
  })());
}
