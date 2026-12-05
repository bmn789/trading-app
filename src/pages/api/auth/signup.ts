import type { APIRoute } from 'astro';
import { createSession, hashPassword, json, normEmail, readJson, validateSignup } from '../../../lib/server/auth';
import { getDb, type UserDoc } from '../../../lib/server/db';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
  const b = await readJson(request);
  if (!b) return json({ message: 'Invalid request body' }, 400);
  const bad = validateSignup(b);
  if (bad) return json({ message: bad }, 400);

  const doc: UserDoc = {
    name: String(b.name).trim(),
    email: normEmail(b.email),
    phone: String(b.phone).replace(/[\s()-]/g, ''),
    passwordHash: await hashPassword(String(b.password)),
    createdAt: new Date(),
  };
  try {
    const db = await getDb();
    const res = await db.collection<UserDoc>('users').insertOne(doc);
    await createSession(cookies, res.insertedId);
    return json({ user: { name: doc.name, email: doc.email, phone: doc.phone } }, 201);
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return json({ message: 'An account with this email already exists' }, 409);
    return json({ message: `Signup failed: ${(e as Error).message}` }, 500);
  }
};
