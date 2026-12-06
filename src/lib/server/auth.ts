import type { APIContext, AstroCookies } from 'astro';
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { getDb, type SessionDoc, type UserDoc } from './db';
import { ENV } from './env';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const SESSION_COOKIE = 'session';
const SESSION_DAYS = 30;

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });

// ---- passwords -------------------------------------------------------------------------------------------

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, saltHex, keyHex] = stored.split('$');
  if (alg !== 'scrypt' || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// ---- input validation ------------------------------------------------------------------------------------

export const normEmail = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

/** Returns an error message, or null if the signup fields are valid. */
export function validateSignup(b: Record<string, unknown>): string | null {
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  const phone = typeof b.phone === 'string' ? b.phone.replace(/[\s()-]/g, '') : '';
  const password = typeof b.password === 'string' ? b.password : '';
  if (name.length < 2 || name.length > 80) return 'Enter your name (2–80 characters)';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normEmail(b.email)) || normEmail(b.email).length > 254) return 'Enter a valid email address';
  if (!/^\+?\d{10,15}$/.test(phone)) return 'Enter a valid phone number (10–15 digits)';
  if (password.length < 4 || password.length > 128) return 'Password must be 4–128 characters';
  return null;
}

// ---- sessions --------------------------------------------------------------------------------------------

const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

export async function createSession(cookies: AstroCookies, userId: unknown) {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000);
  const db = await getDb();
  await db.collection<SessionDoc>('sessions').insertOne({ tokenHash: hashToken(token), userId, expiresAt });
  cookies.set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: !ENV.DEV, path: '/', expires: expiresAt,
  });
}

export async function destroySession(cookies: AstroCookies) {
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (token) {
    const db = await getDb();
    await db.collection<SessionDoc>('sessions').deleteOne({ tokenHash: hashToken(token) });
  }
  cookies.delete(SESSION_COOKIE, { path: '/' });
}

export type AuthUser = { id: unknown; name: string; email: string; phone: string };

/** The logged-in user for this request, or null. */
export async function getUser(cookies: AstroCookies): Promise<AuthUser | null> {
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  const session = await db.collection<SessionDoc>('sessions').findOne({ tokenHash: hashToken(token), expiresAt: { $gt: new Date() } });
  if (!session) return null;
  const user = await db.collection<UserDoc>('users').findOne({ _id: session.userId as never });
  return user ? { id: user._id, name: user.name, email: user.email, phone: user.phone } : null;
}

/** Use at the top of protected routes: `const a = await requireUser(ctx); if (a instanceof Response) return a;` */
export async function requireUser(ctx: Pick<APIContext, 'cookies'>): Promise<AuthUser | Response> {
  const user = await getUser(ctx.cookies);
  return user ?? json({ message: 'Not signed in' }, 401);
}

/** Reads a JSON object body, or returns null. */
export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const b = await request.json();
    return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
