import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { I18nProvider } from './i18n/I18nContext';
import { initTauriBridgeShim } from './services/tauriBridgeShim';
import './index.css';

initTauriBridgeShim();

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root container not found');
}

ReactDOM.createRoot(rootEl).render(
  <React.StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </React.StrictMode>
);
