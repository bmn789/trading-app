import { useEffect, useState, type SubmitEvent } from 'react';

/** Login / signup form. On success it goes to the dashboard; signed-in visitors are sent there straight away. */
export default function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
  const signup = mode === 'signup';
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'same-origin' }).then((r) => { if (r.ok) location.href = '/'; }).catch(() => {});
  }, []);

  const submit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(signup ? f : { email: f.email, password: f.password }),
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) throw new Error(body.message ?? 'Something went wrong');
      location.href = '/';
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className="auth">
      <form className="auth-card" onSubmit={submit}>
        <h1>{signup ? 'Create your account' : 'Sign in'}</h1>
        {signup && (
          <label>Name
            <input value={f.name} onChange={set('name')} autoComplete="name" required autoFocus />
          </label>
        )}
        <label>Email
          <input type="email" value={f.email} onChange={set('email')} autoComplete="email" required autoFocus={!signup} />
        </label>
        {signup && (
          <label>Phone
            <input type="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" placeholder="+91 98765 43210" required />
          </label>
        )}
        <label>Password
          <input type="password" value={f.password} onChange={set('password')} required
            autoComplete={signup ? 'new-password' : 'current-password'} minLength={signup ? 4 : undefined} />
        </label>
        {signup && <small className="auth-hint">At least 4 characters.</small>}
        {error && <div className="msg-err px-2 py-1 text-xs" role="alert">{error}</div>}
        <button type="submit" className="buy" disabled={busy}>{busy ? 'Please wait…' : signup ? 'Sign up' : 'Sign in'}</button>
        <p className="auth-alt">
          {signup ? <>Already have an account? <a href="/login">Sign in</a></> : <>New here? <a href="/signup">Create an account</a></>}
        </p>
      </form>
    </main>
  );
}
