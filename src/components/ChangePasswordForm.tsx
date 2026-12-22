import { useEffect, useRef, useState } from 'react';
import { useForm, type FieldErrors, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { changePasswordFormSchema, MIN_PASSWORD, type ChangePasswordFormInput } from '../lib/schemas/auth';
import { authService } from '../services/authService';

const firstError = (errors: FieldErrors<ChangePasswordFormInput>): string =>
  Object.entries(errors).find(([, e]) => e?.message)?.[1]?.message ?? '';

/** Change email and/or password (needs the old password). Confirms first, then signs the user out. */
export default function ChangePasswordForm() {
  const [currentEmail, setCurrentEmail] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const dlg = useRef<HTMLDialogElement>(null);

  // The rules need the signed-in email (typing it again is not a change), which arrives after the first render.
  const emailRef = useRef('');
  const { register, handleSubmit, watch, formState: { errors } } = useForm<ChangePasswordFormInput>({
    defaultValues: { newEmail: '', oldPassword: '', newPassword: '', confirm: '' },
    resolver: ((values, context, options) =>
      zodResolver(changePasswordFormSchema(emailRef.current))(values, context, options)) as Resolver<ChangePasswordFormInput>,
  });

  useEffect(() => {
    authService.me().then((u) => {
      if (!u) return;
      emailRef.current = u.email;
      setCurrentEmail(u.email);
    });
  }, []);

  const f = watch();
  const newEmail = f.newEmail.trim();
  const changingEmail = !!newEmail && newEmail.toLowerCase() !== currentEmail.toLowerCase();
  const changingPassword = !!f.newPassword;
  const what = [changingEmail && 'email', changingPassword && 'password'].filter(Boolean).join(' and ');

  // Step 1: validate, then ask for confirmation.
  const review = handleSubmit(() => {
    setError('');
    dlg.current?.showModal();
  });

  // Step 2: user confirmed.
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await authService.changePassword({
        oldPassword: f.oldPassword,
        newPassword: changingPassword ? f.newPassword : undefined,
        newEmail: changingEmail ? newEmail : undefined,
      });
      dlg.current?.close();
      setDone(true);
      setTimeout(() => { location.href = '/login'; }, 1500);
    } catch (err) {
      dlg.current?.close();
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <main className="auth">
        <div className="auth-card">
          <h1>Your {what} was changed</h1>
          <p className="auth-alt">You have been logged out. Redirecting to sign in…</p>
          <a href="/login"><button type="button" className="buy">Sign in now</button></a>
        </div>
      </main>
    );
  }

  const message = error || firstError(errors);

  return (
    <main className="auth">
      <form className="auth-card" onSubmit={review} noValidate>
        <h1>Account settings</h1>
        <p className="auth-hint">Change your email, your password, or both. You will be signed out afterwards.</p>
        <label>New email <span className="auth-hint">(optional{currentEmail ? ` · current: ${currentEmail}` : ''})</span>
          <input type="email" {...register('newEmail')} autoComplete="email" placeholder="Leave empty to keep it" />
        </label>
        <label>New password <span className="auth-hint">(optional)</span>
          <input type="password" {...register('newPassword')} autoComplete="new-password" placeholder="Leave empty to keep it" />
        </label>
        {changingPassword && (
          <label>Confirm new password
            <input type="password" {...register('confirm')} autoComplete="new-password" />
          </label>
        )}
        <small className="auth-hint">Passwords need at least {MIN_PASSWORD} characters.</small>
        <label>Old password <span className="auth-hint">(required to confirm it&apos;s you)</span>
          <input type="password" {...register('oldPassword')} autoComplete="current-password" />
        </label>
        {message && <div className="msg-err px-2 py-1 text-xs" role="alert">{message}</div>}
        <button type="submit" className="buy">Save changes</button>
        <p className="auth-alt"><a href="/">Back to dashboard</a></p>
      </form>

      <dialog ref={dlg} className="confirm-modal">
        <h2>Log out after this change?</h2>
        <p>
          You are about to change your {what}
          {changingEmail ? <> to <b>{newEmail}</b></> : null}.
        </p>
        <div className="confirm-body">
          For security you will be <b>logged out on all devices</b> and need to sign in again
          with your {changingEmail ? 'new email' : 'email'}{changingPassword ? ' and new password' : ' and current password'}.
        </div>
        <div className="confirm-actions">
          <button type="button" className="btn-ghost" onClick={() => dlg.current?.close()} disabled={busy}>Cancel</button>
          <button type="button" className="buy" onClick={submit} disabled={busy}>{busy ? 'Please wait…' : 'Yes, change & log me out'}</button>
        </div>
      </dialog>
    </main>
  );
}
