import { createStore } from 'zustand/vanilla';
import { persist } from 'zustand/middleware';

export interface AccountState {
  apiKey: string;
  apiSecret: string;
  token: string;
  setCredentials: (c: { apiKey: string; apiSecret: string }) => void;
  setToken: (token: string) => void;
}

/**
 * Single source of truth for Groww credentials, persisted to localStorage.
 * Vanilla store so both React (via useStore) and plain scripts can use it.
 */
export const accountStore = createStore<AccountState>()(
  persist(
    (set) => ({
      apiKey: '',
      apiSecret: '',
      token: '',
      setCredentials: ({ apiKey, apiSecret }) => set({ apiKey, apiSecret }),
      setToken: (token) => set({ token }),
    }),
    {
      name: 'groww-account',
      partialize: ({ apiKey, apiSecret, token }) => ({ apiKey, apiSecret, token }),
    },
  ),
);
