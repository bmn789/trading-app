import type { APIRoute } from 'astro';
import { json, readJson, requireUser } from '../../../lib/server/auth';
import { getDb } from '../../../lib/server/db';
import { defaultChart, sanitizeChart, type SavedChart } from '../../../lib/chartValidate';

export const prerender = false;

type ChartDoc = Partial<SavedChart> & { userId: unknown; updatedAt: Date };

/** The saved chart setup, with defaults filled in for anything not stored yet. */
export const GET: APIRoute = async (ctx) => {
  const u = await requireUser(ctx);
  if (u instanceof Response) return u;
  try {
    const db = await getDb();
    const doc = await db.collection<ChartDoc>('chart_states').findOne({ userId: u.id as never });
    return json({ state: { ...defaultChart(), ...sanitizeChart(doc) } });
  } catch (e) {
    return json({ message: (e as Error).message }, 500);
  }
};

/** Merge-patches the saved chart setup. Only known, valid fields are stored. */
export const PUT: APIRoute = async (ctx) => {
  const u = await requireUser(ctx);
  if (u instanceof Response) return u;
  const b = await readJson(ctx.request);
  if (!b) return json({ message: 'Invalid request body' }, 400);
  const patch = sanitizeChart(b);
  try {
    const db = await getDb();
    const col = db.collection<ChartDoc>('chart_states');
    await col.updateOne({ userId: u.id as never }, { $set: { ...patch, updatedAt: new Date() } }, { upsert: true });
    const doc = await col.findOne({ userId: u.id as never });
    return json({ state: { ...defaultChart(), ...sanitizeChart(doc) } });
  } catch (e) {
    return json({ message: (e as Error).message }, 500);
  }
};
