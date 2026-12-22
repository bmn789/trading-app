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
      const r = await fetchService.get<{ user?: AuthUser }>('/api/auth/me', { redirectOn401: false });
      return r.ok ? (r.data.user ?? null) : null;
    } catch {
      return null;
    }
  },
  async login(email: string, password: string) {
    check(await fetchService.post<Msg>('/api/auth/login', { email, password }, { redirectOn401: false }));
  },
  async signup(f: { name: string; email: string; phone: string; password: string }) {
    check(await fetchService.post<Msg>('/api/auth/signup', f, { redirectOn401: false }));
  },
  async logout() {
    await fetchService.post('/api/auth/logout', undefined, { redirectOn401: false }).catch(() => {});
  },
  async changePassword(body: { oldPassword: string; newPassword?: string; newEmail?: string }) {
    check(await fetchService.post<Msg>('/api/auth/change-password', body));
  },
};
