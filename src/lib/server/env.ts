import { getSecret } from "astro:env/server";

/**
 * Single place where environment variables are read. Server-only.
 * Usage: import { ENV } from '../lib/server/env'; ENV.MONGODB_URI
 *
 * Values are read lazily (getters) so runtime env on serverless hosts is picked up,
 * and missing vars only fail when actually used.
 */
const read = (k: string): string | undefined => getSecret(k);

export const ENV = {
  // MongoDB
  get MONGODB_URI() { return read('MONGODB_URI'); },
  get MONGODB_DB() { return read('MONGODB_DB') || 'trading'; },

  // INDstocks
  get INDTOKEN() { return read('INDTOKEN'); },

  // Groww
  get GROWW_ACCESS_TOKEN() { return read('GROWW_ACCESS_TOKEN'); },
  get GROWW_API_KEY() { return read('GROWW_API_KEY'); },
  get GROWW_API_SECRET() { return read('GROWW_API_SECRET'); },

  // Admin: comma-separated emails allowed to open /admin pages
  get ADMIN_EMAILS() { return read('ADMIN_EMAILS'); },

  // Build mode
  get DEV(): boolean { return !!import.meta.env.DEV; },
};
