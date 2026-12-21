import type { APIRoute } from 'astro';
import { json, readJson, requireUser } from '../../../lib/server/auth';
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
  const b = await readJson(ctx.request);
  if (!b) return json({ ok: false, error: 'Invalid request body' }, 400);

  const { type } = b;
  const price = Number(b.price);
  const signal = typeof b.signal === 'string' && b.signal.length > 0 && b.signal.length <= 200 ? b.signal : null;
  if (!['buy', 'sell', 'short', 'ibuy', 'cover', 'exit'].includes(type as string)) return json({ ok: false, error: 'Invalid order type' }, 400);

  let run: (p: Paper) => Outcome;
  if (type === 'exit') {
    const oid = b.oid;
    if (typeof oid !== 'string' || !/^[A-Z0-9_-]{1,60}$/i.test(oid)) return json({ ok: false, error: 'Invalid order id' }, 400);
    run = (p) => exitOrder(p, oid, price, b.auto === true);
  } else {
    const { code } = b;
    const name = typeof b.name === 'string' ? b.name.slice(0, 120) : '';
    const qty = Number(b.qty);
    if (typeof code !== 'string' || !/^[A-Z0-9_]{1,40}$/i.test(code)) return json({ ok: false, error: 'Invalid stock code' }, 400);
    if (type !== 'cover' && !name) return json({ ok: false, error: 'Stock name is required' }, 400);
    const stock = { code, name };
    const coverOid = typeof b.oid === 'string' && /^[A-Z0-9_-]{1,60}$/i.test(b.oid) ? b.oid : undefined;
    run = (p) =>
      type === 'buy' ? placeOrder(p, 'BUY', stock, qty, price)
      : type === 'sell' ? placeOrder(p, 'SELL', stock, qty, price)
      : type === 'short' ? openIntraday(p, 'SELL', stock, qty, price)
      : type === 'ibuy' ? openIntraday(p, 'BUY', stock, qty, price)
      : closeShort(p, code, qty, price, b.auto === true, Date.now(), coverOid);
  }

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
