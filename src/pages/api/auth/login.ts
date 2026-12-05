import type { APIRoute } from 'astro';
import { createSession, json, normEmail, readJson, verifyPassword } from '../../../lib/server/auth';
import { getDb, type UserDoc } from '../../../lib/server/db';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
  const b = await readJson(request);
  const email = normEmail(b?.email);
  const password = typeof b?.password === 'string' ? b.password : '';
  if (!email || !password) return json({ message: 'Email and password are required' }, 400);
  try {
    const db = await getDb();
    const user = await db.collection<UserDoc>('users').findOne({ email });
    // Same message for an unknown email and a wrong password.
    if (!user || !(await verifyPassword(password, user.passwordHash))) return json({ message: 'Invalid email or password' }, 401);
    await createSession(cookies, user._id);
    return json({ user: { name: user.name, email: user.email, phone: user.phone } });
  } catch (e) {
    return json({ message: `Login failed: ${(e as Error).message}` }, 500);
  }
};
