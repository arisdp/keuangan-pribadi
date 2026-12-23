import { Suspense, useState } from 'react';
import { ErrorBoundary } from './components/layout/ErrorBoundary';
import { secureStorage } from './utils/secureStorage';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { PENDING_INITIAL_SEED_STORAGE_KEY } from './utils/authSessionConstants';
import { User } from './types';

const LoginScreen = lazyWithRetry<{
  onLoginSuccess: (user: User, dataChoice: 'empty' | 'sample', isNewRegistration?: boolean) => void;
}>(() => import('./components/layout/LoginScreen').then((m) => ({ default: m.LoginScreen })));
const AuthenticatedApp = lazyWithRetry<{ onLogout?: () => void }>(() => import('./App'));

export { PENDING_INITIAL_SEED_STORAGE_KEY };

export interface InitialAuthTransition {
  user: User;
  dataChoice: 'empty' | 'sample';
  isNewRegistration?: boolean;
}

export function AppShell() {
  const [hasSession, setHasSession] = useState<boolean>(() => {
    try {
      const saved = secureStorage.getItem('fin_current_user');
      return Boolean(saved && JSON.parse(saved)?.username);
    } catch {
      return false;
    }
  });

  const handleLoginSuccess = (
    user: User,
    dataChoice: 'empty' | 'sample',
    isNewRegistration?: boolean
  ) => {
    secureStorage.setItem('fin_current_user', JSON.stringify(user));
    try {
      window.sessionStorage.removeItem('nw_pending_sample_seed');
      if (isNewRegistration) {
        window.sessionStorage.setItem(PENDING_INITIAL_SEED_STORAGE_KEY, dataChoice);
      } else {
        window.sessionStorage.removeItem(PENDING_INITIAL_SEED_STORAGE_KEY);
      }
    } catch {
      // Ignore sessionStorage restrictions
    }
    setHasSession(true);
  };

  const handleShellLogout = () => {
    try {
      window.sessionStorage.removeItem(PENDING_INITIAL_SEED_STORAGE_KEY);
      window.sessionStorage.removeItem('nw_pending_sample_seed');
    } catch {
      // Ignore sessionStorage restrictions
    }
    setHasSession(false);
  };

  if (!hasSession) {
    return (
      <ErrorBoundary fallbackTitle="Layar Autentikasi Nusantara Wealth">
        <Suspense
          fallback={
            <div className="min-h-dvh bg-slate-50 flex flex-col items-center justify-center gap-3 p-6 text-slate-700 font-sans">
              <div className="w-10 h-10 rounded-xl bg-slate-900 text-white font-display font-bold flex items-center justify-center">
                N
              </div>
              <p className="text-sm font-medium text-slate-600">
                Memuat halaman masuk Nusantara Wealth...
              </p>
            </div>
          }
        >
          <LoginScreen onLoginSuccess={handleLoginSuccess} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary fallbackTitle="Ruang Kerja Nusantara Wealth">
      <Suspense
        fallback={
          <div className="min-h-dvh bg-slate-50 flex flex-col items-center justify-center gap-3 p-6 text-slate-700 font-sans">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white font-display font-bold flex items-center justify-center">
              N
            </div>
            <p className="text-sm font-medium text-slate-600">
              Memuat ruang kerja Nusantara Wealth...
            </p>
          </div>
        }
      >
        <AuthenticatedApp onLogout={handleShellLogout} />
      </Suspense>
    </ErrorBoundary>
  );
}

export default AppShell;
