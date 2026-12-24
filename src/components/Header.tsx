import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { useSession } from '../session.tsx';

export function Header() {
  const { user } = useSession();
  const [failed, setFailed] = useState(false);

  async function signOut() {
    try {
      location.assign(await api.signOut());
    } catch {
      setFailed(true); // never look signed out while the session is still open
    }
  }

  return (
    <header className="sticky top-0 z-20 bg-canvas/90 backdrop-blur">
      <div className="mx-auto flex h-18 max-w-6xl items-center justify-between px-5">
        <Link to="/" className="flex items-center gap-2.5 text-xl font-semibold tracking-tight">
          <img src="/favicon.svg" alt="" className="size-8" /> Folio
        </Link>
        <nav className="flex items-center gap-1">
          {user ? (
            <>
              <Link to="/documents" className="btn btn-quiet h-10 px-4">My documents</Link>
              <button onClick={signOut} className="btn h-10 px-4 text-muted hover:bg-surface">{failed ? 'Try again' : 'Sign out'}</button>
            </>
          ) : (
            <Link to="/signin" className="btn btn-primary h-10 px-5">Sign in</Link>
          )}
        </nav>
      </div>
    </header>
  );
}
