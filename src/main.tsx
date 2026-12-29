import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { Header } from './components/Header.tsx';
import './index.css';
import { ClaimPage } from './pages/ClaimPage.tsx';
import { Claims } from './pages/Claims.tsx';
import { DocumentPage } from './pages/DocumentPage.tsx';
import { Documents } from './pages/Documents.tsx';
import { Landing } from './pages/Landing.tsx';
import { SignIn } from './pages/SignIn.tsx';
import { TariffPage } from './pages/TariffPage.tsx';
import { Tariffs } from './pages/Tariffs.tsx';
import { SessionProvider, useSession } from './session.tsx';

function SignedIn({ children }: { children: ReactNode }) {
  return useSession().user ? children : <Navigate to="/signin" replace />;
}

function Team({ may, children }: { may: 'tariffs' | 'claims'; children: ReactNode }) {
  const { user } = useSession();
  return user?.[may] ? children : <Navigate to={user ? '/documents' : '/signin'} replace />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SessionProvider>
      <BrowserRouter>
        <Header />
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/signin" element={<SignIn />} />
          <Route path="/documents" element={<SignedIn><Documents /></SignedIn>} />
          <Route path="/documents/:id" element={<SignedIn><DocumentPage /></SignedIn>} />
          <Route path="/claims" element={<Team may="claims"><Claims /></Team>} />
          <Route path="/claims/:id" element={<Team may="claims"><ClaimPage /></Team>} />
          <Route path="/tariffs" element={<Team may="tariffs"><Tariffs /></Team>} />
          <Route path="/tariffs/:id" element={<Team may="tariffs"><TariffPage /></Team>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </SessionProvider>
  </StrictMode>,
);
