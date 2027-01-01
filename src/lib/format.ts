import { inr } from './paperCore';

export const n2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const cls = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : '');
export const sgn = (n: number) => (n > 0 ? '+' : n < 0 ? '-' : '');
export const pct = (n: number) => `${sgn(n)}${n2(Math.abs(n))}%`;
export const signedInr = (n: number) => `${n > 0 ? '+' : ''}${inr(n)}`;
/** '' / garbage -> NaN, so "not entered yet" is told apart from 0 */
export const num = (s: string) => (s.trim() === '' ? NaN : Number(s));
