import { lazy, Suspense, useState } from 'react';
import { LoginScreen } from './components/LoginScreen';
import { secureStorage } from './utils/secureStorage';
import { User } from './types';

const AuthenticatedApp = lazy(() => import('./App'));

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
    if (isNewRegistration && dataChoice === 'sample') {
      try {
        window.sessionStorage.setItem('nw_pending_sample_seed', '1');
      } catch {
        // Ignore sessionStorage restrictions
      }
    }
    setHasSession(true);
  };

  if (!hasSession) {
    return <LoginScreen onLoginSuccess={handleLoginSuccess} />;
  }

  return (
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
      <AuthenticatedApp />
    </Suspense>
  );
}

export default AppShell;
