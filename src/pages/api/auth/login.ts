import type { APIRoute } from 'astro';
import { createSession, json, readJson, verifyPassword } from '../../../lib/server/auth';
import { firstMessage } from '../../../lib/schemas/common';
import { loginSchema } from '../../../lib/schemas/auth';
import { getDb, type UserDoc } from '../../../lib/server/db';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
  const parsed = loginSchema.safeParse(await readJson(request));
  if (!parsed.success) return json({ message: firstMessage(parsed.error) }, 400);
  const { email, password } = parsed.data;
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
