import { z } from 'zod';

export const INTERVAL_RE = /^(1|2|3|4|5|10|15|30|60|120|180|240)minute$|^1(day|week|month)$/;

const BAD_TIME = 'Invalid start_time/end_time';

/** Query string of /api/stocks/history (keys use the INDstocks names). Field order = order of error messages. */
export const historyQuerySchema = z.object({
  interval: z.string('Invalid interval').regex(INTERVAL_RE, 'Invalid interval'),
  'scrip-codes': z.string('Invalid scrip-codes').regex(/^[A-Z0-9_,]+$/i, 'Invalid scrip-codes'),
  start_time: z.string(BAD_TIME).regex(/^\d+$/, BAD_TIME).transform(Number),
  end_time: z.string(BAD_TIME).regex(/^\d+$/, BAD_TIME).transform(Number),
});

export const candleSchema = z.object({ ts: z.number(), o: z.number(), h: z.number(), l: z.number(), c: z.number(), v: z.number().catch(0) });

/** Upstream / proxy response: { data: { [scrip]: { candles: [...] } } }. Only the candles are checked. */
export const historyResponseSchema = z.object({
  data: z.record(z.string(), z.object({ candles: z.array(candleSchema).default([]) })).optional(),
});
