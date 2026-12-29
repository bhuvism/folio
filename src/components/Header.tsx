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
    <header className="print:hidden sticky top-0 z-20 bg-canvas/90 backdrop-blur">
      <div className="mx-auto flex h-18 max-w-6xl items-center justify-between px-5">
        <Link to="/" className="flex items-center gap-2.5 text-xl font-semibold tracking-tight">
          <img src="/favicon.svg" alt="" className="size-8" /> <span className={user?.claims ? 'sr-only sm:not-sr-only' : ''}>Folio</span>
        </Link>
        <nav className="flex items-center gap-1">
          {user ? (
            <>
              <Link to="/documents" className="btn btn-quiet h-10 px-2 sm:px-4"><span className="hidden sm:inline">My documents</span><span className="sm:hidden">{user.claims ? 'Docs' : 'Documents'}</span></Link>
              {user.claims && <Link to="/claims" className="btn btn-quiet h-10 px-2 sm:px-4">Claims</Link>}
              {user.tariffs && <Link to="/tariffs" className="btn btn-quiet h-10 px-2 sm:px-4">Tariffs</Link>}
              <button onClick={signOut} className="btn h-10 px-2 whitespace-nowrap text-muted sm:px-4 hover:bg-surface">{failed ? 'Try again' : 'Sign out'}</button>
            </>
          ) : (
            <Link to="/signin" className="btn btn-primary h-10 px-5">Sign in</Link>
          )}
        </nav>
      </div>
    </header>
  );
}
