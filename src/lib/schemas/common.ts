import { z } from 'zod';

/** First human-readable message of a failed parse (what the API routes send back as the error). */
export const firstMessage = (e: z.ZodError, fallback = 'Invalid request') => e.issues[0]?.message ?? fallback;

/** Parses an API response; anything that does not match the schema counts as an empty response (`{}`). */
export const parseResponse = <T extends z.ZodType>(schema: T, data: unknown): z.output<T> => {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  console.warn('API response did not match its schema; treating it as empty.', r.error.issues);
  return schema.parse({});
};

/** Mirrors `Number(v)`: lets the business rules in paperCore produce the "enter a valid price" style messages. */
export const looseNumber = z.unknown().transform((v) => Number(v));

/** A finite number (rejects NaN / Infinity). */
export const finite = z.number().refine(Number.isFinite, 'Invalid number');
