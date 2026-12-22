import { meResponseSchema } from '../lib/schemas/auth';
import type { ChangePasswordFormInput, LoginInput, SignupInput } from '../lib/schemas/auth';
import { parseResponse } from '../lib/schemas/common';
import { fetchService } from './fetchService';

export type AuthUser = { name: string; email: string; phone?: string };
type Msg = { message?: string };

/** Throws an Error carrying the server's message when the call failed. */
function check(r: { ok: boolean; data: Msg }) {
  if (!r.ok) throw new Error(r.data.message ?? 'Something went wrong');
}

export const authService = {
  /** The signed-in user, or null when signed out / the request failed. Never redirects. */
  async me(): Promise<AuthUser | null> {
    try {
      const r = await fetchService.get('/api/auth/me', { redirectOn401: false });
      return r.ok ? (parseResponse(meResponseSchema, r.data).user ?? null) : null;
    } catch {
      return null;
    }
  },
  async login(f: LoginInput) {
    check(await fetchService.post<Msg>('/api/auth/login', f, { redirectOn401: false }));
  },
  async signup(f: SignupInput) {
    check(await fetchService.post<Msg>('/api/auth/signup', f, { redirectOn401: false }));
  },
  async logout() {
    await fetchService.post('/api/auth/logout', undefined, { redirectOn401: false }).catch(() => {});
  },
  async changePassword(f: Pick<ChangePasswordFormInput, 'oldPassword'> & { newPassword?: string; newEmail?: string }) {
    check(await fetchService.post<Msg>('/api/auth/change-password', f));
  },
};
