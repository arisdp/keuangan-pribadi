import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import { initGlobalLogger } from './utils/logger.ts';
import AppShell from './AppShell.tsx';
import { ThemeProvider } from './ThemeContext.tsx';
import './index.css';

// Disable console.log and debug output in production builds
initGlobalLogger();

// Register PWA Service Worker in production only; unregister stale dev SWs to prevent cached /src/* modules
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const isProd = Boolean((import.meta as ImportMeta & { env?: { PROD?: boolean } }).env?.PROD);
    if (isProd) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    } else {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        regs.forEach((reg) => reg.unregister().catch(() => {}));
      }).catch(() => {});
      if ('caches' in window) {
        caches.keys().then((keys) => {
          keys.forEach((key) => caches.delete(key).catch(() => {}));
        }).catch(() => {});
      }
    }
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <AppShell />
    </ThemeProvider>
  </StrictMode>,
);

