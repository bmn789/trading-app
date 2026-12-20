import { freshAccount, withOids, type Paper } from '../paperCore';
import { getDb } from './db';

type AccountDoc = Paper & { userId: unknown; version: number };

const strip = ({ cash, positions, shorts, trades, realized, signals }: AccountDoc): Paper =>
  withOids({ cash, positions, shorts, trades, realized, signals: signals ?? [] });

async function col() {
  return (await getDb()).collection<AccountDoc>('paper_accounts');
}

/** Loads the user's account, creating it with the starting cash on first access. */
export async function getAccount(userId: unknown): Promise<Paper> {
  const c = await col();
  await c.updateOne({ userId: userId as never }, { $setOnInsert: { ...freshAccount(), userId: userId as never, version: 0 } }, { upsert: true })
    .catch((e: { code?: number }) => { if (e.code !== 11000) throw e; }); // lost an upsert race: the account exists
  const doc = await c.findOne({ userId: userId as never });
  return strip(doc!);
}

export async function resetAccount(userId: unknown): Promise<Paper> {
  const c = await col();
  await c.updateOne({ userId: userId as never }, { $set: freshAccount(), $inc: { version: 1 } }, { upsert: true });
  return getAccount(userId);
}

export type Mutation = { ok: true; next: Paper } | { ok: false; error: string };

/**
 * Applies a pure account transition with optimistic concurrency, so two simultaneous orders can't overwrite
 * each other. Returns the saved account (or the unchanged one with an error).
 */
export async function mutateAccount(
  userId: unknown,
  fn: (p: Paper) => Mutation | Paper,
): Promise<{ ok: true; account: Paper; changed: boolean } | { ok: false; error: string; account: Paper }> {
  const c = await col();
  for (let attempt = 0; attempt < 4; attempt++) {
    await getAccount(userId);
    const doc = (await c.findOne({ userId: userId as never }))!;
    const current = strip(doc);
    const r = fn(current);
    const next = 'ok' in r && typeof r.ok === 'boolean' ? r : { ok: true as const, next: r as Paper };
    if (!next.ok) return { ok: false, error: next.error, account: current };
    if (next.next === current) return { ok: true, account: current, changed: false };
    const res = await c.updateOne({ userId: userId as never, version: doc.version }, { $set: next.next, $inc: { version: 1 } });
    if (res.modifiedCount === 1) return { ok: true, account: next.next, changed: true };
  }
  return { ok: false, error: 'Account is busy, please retry', account: strip((await (await col()).findOne({ userId: userId as never }))!) };
}
