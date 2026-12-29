import { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router';
import type { User } from '../../shared/types.ts';
import { api } from '../api.ts';
import { ErrorNote } from '../components/ui.tsx';
import { useSession } from '../session.tsx';

interface GoogleId {
  initialize(options: { client_id: string; callback: (response: { credential: string }) => void }): void;
  renderButton(parent: HTMLElement, options: Record<string, unknown>): void;
}
declare global { interface Window { google?: { accounts: { id: GoogleId } } } }

export function SignIn() {
  const { config, user, setUser } = useSession();
  const [error, setError] = useState(() =>
    new URLSearchParams(location.search).has('failed') ? 'Sign-in failed. Please try again.' : '');
  const button = useRef<HTMLDivElement>(null);

  const finish = (signingIn: Promise<User>) => {
    setError('');
    signingIn.then(setUser).catch((err: Error) => setError(err.message));
  };

  useEffect(() => {
    if (!config.googleClientId || user) return;
    const show = () => {
      if (!window.google || !button.current) return;
      window.google.accounts.id.initialize({
        client_id: config.googleClientId,
        callback: ({ credential }) => finish(api.signInWithGoogle(credential)),
      });
      window.google.accounts.id.renderButton(button.current, { size: 'large', shape: 'pill', width: 300, text: 'continue_with' });
    };
    if (window.google) return show();
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.onload = show;
    script.onerror = () => setError('Google sign-in could not load. Please check your connection.');
    document.head.append(script);
  }, [config.googleClientId, user]);

  if (user) return <Navigate to="/documents" replace />;
  return (
    <main className="mx-auto max-w-md px-5 py-16">
      <div className="rounded-card bg-surface p-8 text-center">
        <h1 className="text-3xl font-medium">Sign in to Folio</h1>
        <p className="mt-2 text-muted">Your documents stay tied to your account.</p>
        <div className="mt-8 flex flex-col items-center gap-4">
          {config.accessSignIn && <a className="btn btn-primary" href="/api/auth/access">Continue with email</a>}
          <div ref={button} />
          {config.devLogin && (
            <button className="btn btn-primary" onClick={() => finish(api.signInAsTestUser())}>Continue as test user</button>
          )}
          {config.devLogin && (
            <button className="btn btn-quiet" onClick={() => finish(api.signInAsTestUser('approver'))}>Continue as test approver</button>
          )}
          {!config.accessSignIn && !config.googleClientId && !config.devLogin && <p className="text-muted">Sign-in is not available yet.</p>}
          <ErrorNote>{error}</ErrorNote>
        </div>
      </div>
    </main>
  );
}
