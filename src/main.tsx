import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { db, migrateOriginalTitles, requestPersistence } from './db/db';
import { mergeDuplicateEpisodes, repairSeries } from './db/content';
import { startSync } from './lib/sync';
import { backfillPosters, refreshAiring, shareTmdbKey } from './lib/tmdb';
import { applyTheme, type Theme } from './lib/theme';
import './styles.css';

registerSW({ immediate: true });
requestPersistence();
migrateOriginalTitles().catch(() => {}).finally(() => {
  startSync().catch(() => {});
  setTimeout(() => mergeDuplicateEpisodes().then(repairSeries).catch(() => {}).then(shareTmdbKey).catch(() => {}).then(backfillPosters).then(() => refreshAiring()).catch(() => {}), 4000);
});
db.settings.get('theme').then((t) => applyTheme((t?.value as Theme) ?? 'system')).catch(() => {});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
);
