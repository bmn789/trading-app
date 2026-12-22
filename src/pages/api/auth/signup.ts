import type { APIRoute } from 'astro';
import { createSession, hashPassword, json, readJson } from '../../../lib/server/auth';
import { firstMessage } from '../../../lib/schemas/common';
import { signupSchema } from '../../../lib/schemas/auth';
import { getDb, type UserDoc } from '../../../lib/server/db';

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
  const parsed = signupSchema.safeParse((await readJson(request)) ?? {});
  if (!parsed.success) return json({ message: firstMessage(parsed.error) }, 400);
  const { name, email, phone, password } = parsed.data;

  const doc: UserDoc = {
    name,
    email,
    phone,
    passwordHash: await hashPassword(password),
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
