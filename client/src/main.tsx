import './polyfills';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { CavosProvider } from '@cavos/kit/react';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/Toast';
import { CAVOS_APP_ID } from './hooks/useWallet';
import { hideIntro, showIntro } from './lib/intro';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CavosProvider
      config={{
        appId: CAVOS_APP_ID || undefined,
        chains: ['stellar'],
        defaultChain: 'stellar',
        network: 'testnet',
        // derives the device key slot, never change it once users exist
        appSalt: 'ratesniper-v1',
        // Cavos keeps an encrypted copy of the wallet key tied to the login, so signing in on
        // another browser brings the wallet over. Only turn this on once hardware-isolated
        // recovery is enabled for the environment in the Cavos dashboard (Complete plan).
        socialRecovery: import.meta.env.VITE_CAVOS_SOCIAL_RECOVERY === 'true',
      }}
      modal={{
        appName: 'RateSniper',
        appLogo: document.documentElement.classList.contains('dark') ? '/logo-dark.svg' : '/favicon.svg',
        providers: ['google', 'email'],
        theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
        backgroundColor: document.documentElement.classList.contains('dark') ? '#0d2139' : '#ffffff',
        primaryColor: '#2754ba',
        radius: 8,
      }}
    >
      <ToastProvider>
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      </ToastProvider>
    </CavosProvider>
  </StrictMode>,
);

// let the intro finish its run, even if the app is ready sooner
const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
showIntro();
window.setTimeout(hideIntro, still ? 150 : Math.max(0, 2400 - performance.now()));
