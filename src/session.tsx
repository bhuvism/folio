import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import type { AppConfig, User } from '../shared/types.ts';
import { api } from './api.ts';

interface Session { config: AppConfig; user: User | null; setUser: (user: User | null) => void }

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState<{ config: AppConfig } | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([api.config(), api.me()])
      .then(([config, me]) => { setUser(me); setLoaded({ config }); })
      .catch((err: Error) => setError(err.message));
  }, []);

  if (error) return <p role="alert" className="p-10 text-center text-bad">{error}</p>;
  if (!loaded) return null;
  return <SessionContext value={{ config: loaded.config, user, setUser }}>{children}</SessionContext>;
}

export function useSession(): Session {
  const session = use(SessionContext);
  if (!session) throw new Error('useSession outside SessionProvider');
  return session;
}
