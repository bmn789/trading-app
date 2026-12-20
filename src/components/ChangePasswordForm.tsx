import { useEffect, useRef, useState, type SubmitEvent } from 'react';

const MIN = 4;

/** Change email and/or password (needs the old password). Confirms first, then signs the user out. */
export default function ChangePasswordForm() {
  const [currentEmail, setCurrentEmail] = useState('');
  const [f, setF] = useState({ newEmail: '', oldPassword: '', newPassword: '', confirm: '' });
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const dlg = useRef<HTMLDialogElement>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => b?.user && setCurrentEmail(b.user.email))
      .catch(() => {});
  }, []);

  const newEmail = f.newEmail.trim();
  const changingEmail = !!newEmail && newEmail.toLowerCase() !== currentEmail.toLowerCase();
  const changingPassword = !!f.newPassword;

  // Step 1: validate, then ask for confirmation.
  const review = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    if (!changingEmail && !changingPassword) return setError('Enter a new email or a new password');
    if (!f.oldPassword) return setError('Enter your old password');
    if (changingPassword && f.newPassword.length < MIN) return setError(`New password must be at least ${MIN} characters`);
    if (changingPassword && f.newPassword !== f.confirm) return setError('New passwords do not match');
    dlg.current?.showModal();
  };

  // Step 2: user confirmed.
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          oldPassword: f.oldPassword,
          newPassword: changingPassword ? f.newPassword : undefined,
          newEmail: changingEmail ? newEmail : undefined,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) throw new Error(body.message ?? 'Something went wrong');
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

  const what = [changingEmail && 'email', changingPassword && 'password'].filter(Boolean).join(' and ');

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

  return (
    <main className="auth">
      <form className="auth-card" onSubmit={review} noValidate>
        <h1>Account settings</h1>
        <p className="auth-hint">Change your email, your password, or both. You will be signed out afterwards.</p>
        <label>New email <span className="auth-hint">(optional{currentEmail ? ` · current: ${currentEmail}` : ''})</span>
          <input type="email" value={f.newEmail} onChange={set('newEmail')} autoComplete="email" placeholder="Leave empty to keep it" />
        </label>
        <label>New password <span className="auth-hint">(optional)</span>
          <input type="password" value={f.newPassword} onChange={set('newPassword')} autoComplete="new-password" placeholder="Leave empty to keep it" />
        </label>
        {changingPassword && (
          <label>Confirm new password
            <input type="password" value={f.confirm} onChange={set('confirm')} autoComplete="new-password" />
          </label>
        )}
        <small className="auth-hint">Passwords need at least {MIN} characters.</small>
        <label>Old password <span className="auth-hint">(required to confirm it&apos;s you)</span>
          <input type="password" value={f.oldPassword} onChange={set('oldPassword')} autoComplete="current-password" />
        </label>
        {error && <div className="msg-err px-2 py-1 text-xs" role="alert">{error}</div>}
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
