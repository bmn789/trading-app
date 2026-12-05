import type { APIRoute } from 'astro';
import { json, readJson, requireUser } from '../../../lib/server/auth';
import { closeShort, openShort, placeOrder } from '../../../lib/paperCore';
import { mutateAccount } from '../../../lib/server/paperService';

export const prerender = false;

/** Body: { type: 'buy'|'sell'|'short'|'cover', code, name?, qty, price, auto? } */
export const POST: APIRoute = async (ctx) => {
  const u = await requireUser(ctx);
  if (u instanceof Response) return u;
  const b = await readJson(ctx.request);
  if (!b) return json({ ok: false, error: 'Invalid request body' }, 400);

  const { type, code } = b;
  const name = typeof b.name === 'string' ? b.name.slice(0, 120) : '';
  const qty = Number(b.qty);
  const price = Number(b.price);
  if (typeof code !== 'string' || !/^[A-Z0-9_]{1,40}$/i.test(code)) return json({ ok: false, error: 'Invalid stock code' }, 400);
  if (!['buy', 'sell', 'short', 'cover'].includes(type as string)) return json({ ok: false, error: 'Invalid order type' }, 400);
  if (type !== 'cover' && !name) return json({ ok: false, error: 'Stock name is required' }, 400);

  const stock = { code, name };
  try {
    const r = await mutateAccount(u.id, (p) =>
      type === 'buy' ? placeOrder(p, 'BUY', stock, qty, price)
      : type === 'sell' ? placeOrder(p, 'SELL', stock, qty, price)
      : type === 'short' ? openShort(p, stock, qty, price)
      : closeShort(p, code, qty, price, b.auto === true));
    return r.ok ? json({ ok: true, account: r.account }) : json({ ok: false, error: r.error, account: r.account }, 422);
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 500);
  }
};
