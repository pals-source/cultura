import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { db, requestPersistence } from './db/db';
import { startSync } from './lib/sync';
import { applyTheme, type Theme } from './lib/theme';
import './styles.css';

registerSW({ immediate: true });
requestPersistence();
startSync().catch(() => {});
db.settings.get('theme').then((t) => applyTheme((t?.value as Theme) ?? 'system')).catch(() => {});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
);
