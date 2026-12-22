import type { APIRoute } from 'astro';
import { destroySession, hashPassword, json, readJson, requireUser, verifyPassword } from '../../../lib/server/auth';
import { firstMessage } from '../../../lib/schemas/common';
import { changePasswordSchema } from '../../../lib/schemas/auth';
import { getDb, type SessionDoc, type UserDoc } from '../../../lib/server/db';

export const prerender = false;

/**
 * Changes the signed-in user's password and/or email; requires the current (old) password.
 * On success every session is revoked (this browser too), so the user has to sign in again.
 */
export const POST: APIRoute = async (ctx) => {
  const u = await requireUser(ctx);
  if (u instanceof Response) return u;

  const parsed = changePasswordSchema.safeParse((await readJson(ctx.request)) ?? {});
  if (!parsed.success) return json({ message: firstMessage(parsed.error) }, 400);
  const { oldPassword, newPassword, newEmail } = parsed.data;

  try {
    const db = await getDb();
    const users = db.collection<UserDoc>('users');
    const user = await users.findOne({ _id: u.id as never });
    if (!user || !(await verifyPassword(oldPassword, user.passwordHash))) return json({ message: 'Old password is incorrect' }, 401);

    const set: Partial<UserDoc> = {};
    if (newPassword) set.passwordHash = await hashPassword(newPassword);
    if (newEmail && newEmail !== user.email) {
      if (await users.findOne({ email: newEmail, _id: { $ne: user._id } })) return json({ message: 'An account with this email already exists' }, 409);
      set.email = newEmail;
    }
    if (!Object.keys(set).length) return json({ message: 'Nothing to change' }, 400);

    try {
      await users.updateOne({ _id: user._id }, { $set: set });
    } catch (e) {
      if ((e as { code?: number }).code === 11000) return json({ message: 'An account with this email already exists' }, 409);
      throw e;
    }

    // Log the user out everywhere, including this browser.
    await db.collection<SessionDoc>('sessions').deleteMany({ userId: user._id });
    await destroySession(ctx.cookies);
    return json({ ok: true, loggedOut: true });
  } catch (e) {
    return json({ message: `Update failed: ${(e as Error).message}` }, 500);
  }
};
