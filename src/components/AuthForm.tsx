import { useEffect } from 'react';
import { useForm, type FieldErrors, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, signupSchema } from '../lib/schemas/auth';
import { authService } from '../services/authService';

type Fields = { name: string; email: string; phone: string; password: string };

/** The message to show: the server's answer, else the first thing wrong in the form. */
const firstError = (errors: FieldErrors<Fields>): string =>
  errors.root?.server?.message ?? Object.entries(errors).find(([k, e]) => k !== 'root' && e?.message)?.[1]?.message ?? '';

/**
 * Login / signup form. The fields are checked with the same zod schemas the server uses.
 * On success it goes to the dashboard; signed-in visitors are sent there straight away.
 */
export default function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
  const signup = mode === 'signup';
  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<Fields>({
    defaultValues: { name: '', email: '', phone: '', password: '' },
    resolver: zodResolver(signup ? signupSchema : loginSchema) as unknown as Resolver<Fields>,
  });

  useEffect(() => {
    authService.me().then((u) => { if (u) location.href = '/'; });
  }, []);

  const submit = handleSubmit(async (f) => {
    clearErrors('root');
    try {
      if (signup) await authService.signup(f);
      else await authService.login({ email: f.email, password: f.password });
      location.href = '/';
    } catch (err) {
      setError('root.server', { message: (err as Error).message });
    }
  });

  const error = firstError(errors);

  return (
    <main className="auth">
      <form className="auth-card" onSubmit={submit} noValidate>
        <h1>{signup ? 'Create your account' : 'Sign in'}</h1>
        {signup && (
          <label>Name
            <input {...register('name')} autoComplete="name" required autoFocus />
          </label>
        )}
        <label>Email
          <input type="email" {...register('email')} autoComplete="email" required autoFocus={!signup} />
        </label>
        {signup && (
          <label>Phone
            <input type="tel" {...register('phone')} autoComplete="tel" placeholder="+91 98765 43210" required />
          </label>
        )}
        <label>Password
          <input type="password" {...register('password')} required autoComplete={signup ? 'new-password' : 'current-password'} />
        </label>
        {signup && <small className="auth-hint">At least 4 characters.</small>}
        {error && <div className="msg-err px-2 py-1 text-xs" role="alert">{error}</div>}
        <button type="submit" className="buy" disabled={isSubmitting}>{isSubmitting ? 'Please wait…' : signup ? 'Sign up' : 'Sign in'}</button>
        <p className="auth-alt">
          {signup ? <>Already have an account? <a href="/login">Sign in</a></> : <>New here? <a href="/signup">Create an account</a></>}
        </p>
      </form>
    </main>
  );
}
