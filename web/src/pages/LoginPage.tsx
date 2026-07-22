import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { LockKeyhole } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { ApiError } from '../api/client';

export function LoginPage() {
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname ?? '/';

  if (user) return <Navigate to="/" replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await login(email.trim(), password);
      navigate(from, { replace: true });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Unable to sign in. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="login-page">
      <section className="login-intro" aria-label="ZERO2 dashboard introduction">
        <div className="brand-mark brand-mark--large">Z2</div>
        <p className="eyebrow">Clinical monitoring workspace</p>
        <h1>Review the right subject information at the right time.</h1>
        <p>
          ZERO2 brings Stage 1 monitoring, report tracking, controlled imports and audit history
          into one permission-managed workspace.
        </p>
        <div className="login-intro__security">
          <LockKeyhole size={20} aria-hidden="true" />
          <span>JWT-secured access with database-verified permissions</span>
        </div>
      </section>
      <section className="login-card" aria-labelledby="sign-in-title">
        <div>
          <p className="eyebrow">ZERO2 Monitoring Dashboard</p>
          <h2 id="sign-in-title">Sign in</h2>
          <p>Use the account provided for this environment.</p>
        </div>
        <form onSubmit={submit} className="form-stack">
          <label>
            Email address
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="username"
              required
              autoFocus
            />
          </label>
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          {error ? <div className="inline-alert inline-alert--error" role="alert">{error}</div> : null}
          <button type="submit" className="button button--primary button--large" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="login-card__note">
          Do not share access tokens, credentials or clinical exports.
        </p>
      </section>
    </main>
  );
}
