import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { Header } from './components/Header.tsx';
import './index.css';
import { DocumentPage } from './pages/DocumentPage.tsx';
import { Documents } from './pages/Documents.tsx';
import { Landing } from './pages/Landing.tsx';
import { SignIn } from './pages/SignIn.tsx';
import { SessionProvider, useSession } from './session.tsx';

function SignedIn({ children }: { children: ReactNode }) {
  return useSession().user ? children : <Navigate to="/signin" replace />;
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
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </SessionProvider>
  </StrictMode>,
);
