import { useEffect, useState, type SubmitEvent } from 'react';
import { authService } from '../services/authService';

/** Login / signup form. On success it goes to the dashboard; signed-in visitors are sent there straight away. */
export default function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
  const signup = mode === 'signup';
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  useEffect(() => {
    authService.me().then((u) => { if (u) location.href = '/'; });
  }, []);

  const submit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (signup) await authService.signup(f);
      else await authService.login({ email: f.email, password: f.password });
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
