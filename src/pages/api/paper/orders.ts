import type { APIRoute } from 'astro';
import { json, readJson, requireUser } from '../../../lib/server/auth';
import { firstMessage } from '../../../lib/schemas/common';
import { orderSchema } from '../../../lib/schemas/paper';
import { closeShort, DUP_SIGNAL, exitOrder, openIntraday, placeOrder } from '../../../lib/paperCore';
import { mutateAccount } from '../../../lib/server/paperService';
import type { Outcome, Paper } from '../../../lib/paperCore';

export const prerender = false;

/**
 * Body: { type: 'buy'|'sell'|'short'|'cover'|'ibuy', code, name?, qty, price, auto?, oid? }
 *    ('short' = intraday sell first, 'ibuy' = intraday buy first, 'cover' = close an intraday position, optionally by oid)
 *    or { type: 'exit', oid, price, auto? }   closes the whole order with that order id
 * Automatic trades also send `signal`, a unique id of the signal that caused the order. The server remembers recent
 * signal ids per account, so the same signal can never fill twice (two tabs, a retry, a second device).
 */
export const POST: APIRoute = async (ctx) => {
  const u = await requireUser(ctx);
  if (u instanceof Response) return u;
  const parsed = orderSchema.safeParse(await readJson(ctx.request));
  if (!parsed.success) return json({ ok: false, error: firstMessage(parsed.error, 'Invalid request body') }, 400);
  const o = parsed.data;
  const { price, signal = null } = o;

  const run = (p: Paper): Outcome => {
    if (o.type === 'exit') return exitOrder(p, o.oid, price, o.auto);
    if (o.type === 'cover') return closeShort(p, o.code, o.qty, price, o.auto, Date.now(), o.oid);
    const stock = { code: o.code, name: o.name };
    switch (o.type) {
      case 'buy': return placeOrder(p, 'BUY', stock, o.qty, price);
      case 'sell': return placeOrder(p, 'SELL', stock, o.qty, price);
      case 'short': return openIntraday(p, 'SELL', stock, o.qty, price);
      case 'ibuy': return openIntraday(p, 'BUY', stock, o.qty, price);
    }
  };

  try {
    const r = await mutateAccount(u.id, (p) => {
      if (signal && p.signals?.includes(signal)) return { ok: false, error: DUP_SIGNAL };
      const o = run(p);
      if (!o.ok || !signal) return o;
      return { ok: true, next: { ...o.next, signals: [...(p.signals ?? []), signal].slice(-100) } };
    });
    return r.ok ? json({ ok: true, account: r.account }) : json({ ok: false, error: r.error, account: r.account }, 422);
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 500);
  }
};
