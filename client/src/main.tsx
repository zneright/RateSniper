import './polyfills';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { CavosProvider } from '@cavos/kit/react';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/Toast';
import { CAVOS_APP_ID } from './hooks/useWallet';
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
      }}
      modal={{
        appName: 'RateSniper',
        providers: ['google', 'email'],
        theme: 'dark',
        backgroundColor: '#111113',
        primaryColor: '#ececee',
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
