import { z } from 'zod';

export const MIN_PASSWORD = 4;
export const MAX_PASSWORD = 128;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?\d{10,15}$/;
const BAD_EMAIL = 'Enter a valid email address';

/** A normalized (trimmed, lower-case) email address. */
export const emailField = z.string(BAD_EMAIL).trim().toLowerCase().max(254, BAD_EMAIL).regex(EMAIL, BAD_EMAIL);

/** Sign in. The password is not length-checked: a wrong one is just "Invalid email or password". */
export const loginSchema = z.object({
  email: z.string('Enter your email').trim().toLowerCase().min(1, 'Enter your email'),
  password: z.string('Enter your password').min(1, 'Enter your password'),
});
export type LoginInput = z.input<typeof loginSchema>;

const BAD_NAME = 'Enter your name (2–80 characters)';
const BAD_PHONE = 'Enter a valid phone number (10–15 digits)';
const BAD_PASSWORD = `Password must be ${MIN_PASSWORD}–${MAX_PASSWORD} characters`;

export const signupSchema = z.object({
  name: z.string(BAD_NAME).trim().min(2, BAD_NAME).max(80, BAD_NAME),
  email: emailField,
  phone: z
    .string(BAD_PHONE)
    .transform((s) => s.replace(/[\s()-]/g, ''))
    .pipe(z.string().regex(PHONE, BAD_PHONE)),
  password: z.string(BAD_PASSWORD).min(MIN_PASSWORD, BAD_PASSWORD).max(MAX_PASSWORD, BAD_PASSWORD),
});
export type SignupInput = z.input<typeof signupSchema>;

/** Empty strings from a form count as "not provided". */
const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const SHORT_PASSWORD = `New password must be at least ${MIN_PASSWORD} characters`;

/** Server body of change-password. At least one of newEmail / newPassword is required. */
export const changePasswordSchema = z
  .object({
    oldPassword: z.string().catch(''),
    newPassword: z.preprocess(emptyToUndefined, z.string().min(MIN_PASSWORD, SHORT_PASSWORD).optional()),
    newEmail: z.preprocess(emptyToUndefined, emailField.optional()),
  })
  .refine((b) => b.newPassword || b.newEmail, { message: 'Enter a new email or a new password', path: ['newEmail'] });

/**
 * The change-password form: the server rules plus "enter your old password" and "confirm the new password".
 * `currentEmail` is the signed-in email, so retyping it does not count as a change.
 */
export const changePasswordFormSchema = (currentEmail: string) =>
  z
    .object({
      newEmail: z.string().trim(),
      oldPassword: z.string(),
      newPassword: z.string(),
      confirm: z.string(),
    })
    .superRefine((f, ctx) => {
      const changingEmail = !!f.newEmail && f.newEmail.toLowerCase() !== currentEmail.toLowerCase();
      const changingPassword = !!f.newPassword;
      const bad = (message: string, path: string) => ctx.addIssue({ code: 'custom', message, path: [path] });
      if (!changingEmail && !changingPassword) return bad('Enter a new email or a new password', 'newEmail');
      if (!f.oldPassword) return bad('Enter your old password', 'oldPassword');
      if (changingEmail && !EMAIL.test(f.newEmail)) return bad(BAD_EMAIL, 'newEmail');
      if (changingPassword && f.newPassword.length < MIN_PASSWORD) return bad(SHORT_PASSWORD, 'newPassword');
      if (changingPassword && f.newPassword !== f.confirm) bad('New passwords do not match', 'confirm');
    });
export type ChangePasswordFormInput = z.input<ReturnType<typeof changePasswordFormSchema>>;

export const userSchema = z.object({ name: z.string(), email: z.string(), phone: z.string().optional() });
export const meResponseSchema = z.object({ user: userSchema.optional() });
