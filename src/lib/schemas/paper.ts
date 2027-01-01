import { z } from 'zod';
import type { Paper } from '../paperCore';
import { finite, looseNumber } from './common';

const OID = /^[A-Z0-9_-]{1,60}$/i;
const code = z.string('Invalid stock code').regex(/^[A-Z0-9_]{1,40}$/i, 'Invalid stock code');
const auto = z.boolean().catch(false);
// Automatic trades carry the id of the signal behind them. A missing / malformed one is simply ignored.
const signal = z.string().min(1).max(200).optional().catch(undefined);
const name = z.preprocess((v) => (typeof v === 'string' ? v.slice(0, 120) : ''), z.string());

/**
 * Body of POST /api/paper/orders.
 *  buy / sell / short / ibuy open or reduce a position; cover closes an intraday position (optionally by oid);
 *  exit closes the whole order with that oid. Quantity and price only need to be numbers here: the trading
 *  rules in paperCore produce the user-facing messages for bad values.
 */
export const orderSchema = z.discriminatedUnion(
  'type',
  [
    z.object({
      type: z.enum(['buy', 'sell', 'short', 'ibuy']),
      code,
      name: name.pipe(z.string().min(1, 'Stock name is required')),
      qty: looseNumber,
      price: looseNumber,
      signal,
    }),
    z.object({
      type: z.literal('cover'),
      code,
      name: name.optional(),
      qty: looseNumber,
      price: looseNumber,
      auto,
      signal,
      oid: z.string().regex(OID).optional().catch(undefined),
    }),
    z.object({
      type: z.literal('exit'),
      oid: z.string('Invalid order id').regex(OID, 'Invalid order id'),
      price: looseNumber,
      auto,
      signal,
    }),
  ],
  { error: 'Invalid order type' },
);
export type OrderInput = z.input<typeof orderSchema>;
export type Order = z.output<typeof orderSchema>;

const priceMap = z.record(z.string(), finite);

/** Body of POST /api/paper/squareoff: { prices: {code: ltp}, dayCloses: {code: {istDay: close}} }. */
export const squareOffSchema = z.object({
  prices: priceMap,
  dayCloses: z.record(z.string(), priceMap).default({}),
});

/** Optional field that may also arrive as `null`: MongoDB stores an `undefined` property as null, and old rows have it. */
const opt = <T extends z.ZodType>(s: T) => s.nullish().transform((v) => v ?? undefined);

const trade = z.object({
  id: z.number(),
  oid: opt(z.string()),
  ts: z.number(),
  side: z.enum(['BUY', 'SELL']),
  product: opt(z.literal('INTRADAY')),
  long: opt(z.boolean()),
  auto: opt(z.boolean()),
  short: opt(z.boolean()),
  code: z.string(),
  name: z.string(),
  qty: z.number(),
  price: z.number(),
  realized: z.number(),
});

/** The account the server sends back (checked by paperService before it reaches the store). */
export const paperSchema = z.object({
  cash: z.number(),
  positions: z.array(z.object({ oid: z.string(), code: z.string(), name: z.string(), qty: z.number(), avg: z.number(), short: opt(z.boolean()) })),
  shorts: z.array(
    z.object({
      oid: z.string(), code: z.string(), name: z.string(), qty: z.number(), entry: z.number(), day: z.number(), long: opt(z.boolean()),
    }),
  ),
  trades: z.array(trade),
  realized: z.number(),
  signals: opt(z.array(z.string())),
}) satisfies z.ZodType<Paper>;

const account = paperSchema.optional().catch(undefined);
export const accountResponseSchema = z.object({ account });
export const orderResponseSchema = z.object({ ok: z.boolean().optional(), error: z.string().optional(), account });
export const squareOffResponseSchema = z.object({ changed: z.boolean().optional(), account });
