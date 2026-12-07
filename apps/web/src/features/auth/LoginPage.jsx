import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '../../shared/api/client';
import { useCurrentUser, useSignIn } from '../../shared/hooks/useAuth';
import { Icon } from '../../shared/ui/Icon';

/** Only allow returning to a page inside this app (never an outside link). */
function safeReturnPath(next) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

export function LoginPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const me = useCurrentUser();
  const signIn = useSignIn();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const returnTo = safeReturnPath(params.get('next'));

  if (me.data) return <Navigate to={returnTo} replace />;

  function submit(event) {
    event.preventDefault();
    if (!email.trim() || !password) return setError('Enter your email and password.');
    setError(null);
    signIn.mutate(
      { email: email.trim(), password },
      {
        onSuccess: () => navigate(returnTo, { replace: true }),
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : "Can't reach the server. Try again in a moment."),
      },
    );
  }

  return (
    <div className="flex min-h-screen flex-wrap bg-navy font-sans">
      <section className="flex flex-[1_1_420px] flex-col justify-between gap-10 p-8 text-navy-text sm:p-16">
        <div className="flex items-center gap-3">
          <Icon name="logo" size={34} className="text-[#5BA4F5]" />
          <span className="text-xl font-bold text-white">FleetWatch</span>
        </div>
        <div className="flex max-w-[460px] flex-col gap-4">
          <h1 className="m-0 text-[40px] font-bold leading-[1.15] text-white">Every ship’s internet, on one screen.</h1>
          <p className="m-0 text-base leading-relaxed">
            Track Online, Degraded and Offline status across the fleet, see each ship’s main and backup internet, and
            get alerted the moment a ship loses connectivity.
          </p>
        </div>
        <div className="flex gap-7 text-[13px]">
          <span>
            <strong className="block text-[22px] text-white">Online</strong>Degraded · Offline
          </span>
          <span>
            <strong className="block text-[22px] text-white">Main</strong>+ backup internet
          </span>
          <span>
            <strong className="block text-[22px] text-white">30s</strong>between updates
          </span>
        </div>
      </section>
      <section className="flex flex-[1_1_420px] items-center justify-center bg-page px-4 py-12 sm:px-8">
        <form
          onSubmit={submit}
          noValidate
          className="flex w-full max-w-[400px] flex-col gap-[18px] rounded-2xl border border-line bg-white p-9"
        >
          <div>
            <h2 className="m-0 text-[22px] font-bold">Sign in</h2>
            <p className="mt-1.5 text-sm text-ink-3">Use your company account</p>
          </div>
          {error && (
            <div role="alert" className="rounded-lg bg-offline-bg px-3 py-2.5 text-[13px] font-medium text-offline-fg">
              {error}
            </div>
          )}
          <label className="label">
            Email
            <input
              type="email"
              autoComplete="username"
              className="input h-11 font-normal"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="label">
            Password
            <input
              type="password"
              autoComplete="current-password"
              className={`input h-11 font-normal ${error ? 'input-error' : ''}`}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button type="submit" className="btn-primary h-[46px] text-[15px]" disabled={signIn.isPending}>
            {signIn.isPending ? 'Signing in…' : 'Sign in'}
          </button>
          {params.get('next') && (
            <p className="m-0 text-xs leading-normal text-ink-3">
              Session expired? You'll return to the page you were on after signing in.
            </p>
          )}
          <div className="rounded-lg bg-[#F1F5FB] p-3 text-xs leading-[1.7] text-ink-2">
            <strong className="text-ink">Demo accounts</strong> (password: the{' '}
            <span className="font-mono">DEMO_USER_PASSWORD</span> set in .env)
            <br />
            admin@demo.com · operator@demo.com · viewer@demo.com
          </div>
        </form>
      </section>
    </div>
  );
}
