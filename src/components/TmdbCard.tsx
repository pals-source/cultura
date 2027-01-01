import { useEffect, useState } from 'react';
import { removeTmdbKey, setTmdbKey, shareTmdbKey, testTmdbKey, tmdbSource, type TmdbSource } from '../lib/tmdb';
import { Field } from './ui';

export default function TmdbCard() {
  const [has, setHas] = useState<TmdbSource | undefined>(undefined);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { tmdbSource().then(setHas); }, []);
  if (has === undefined) return null;

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Film ve dizi bilgisi</h2>
      {has ? (
        <div className="spread">
          <span className="small">TMDB bağlı. Afişler, konular ve bölüm adları buradan gelir.{has === 'server' && ' Anahtar öteki cihazından geliyor, burada bir şey girmen gerekmez.'}</span>
          {has === 'device' && <button className="btn danger" onClick={async () => { setErr(''); try { await removeTmdbKey(); setHas(null); } catch (x) { setErr((x as Error).message); } }}>Kaldır</button>}
        </div>
      ) : (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setErr('');
          try { await testTmdbKey(key); await setTmdbKey(key); setHas('device'); setKey(''); await shareTmdbKey().catch(() => {}); }
          catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
        }}>
          <p className="small muted field wide" style={{ margin: 0 }}>
            Yönetmen, oyuncular, süre, sezon/bölüm listesi, kapak ve Türkiye'deki platformlar otomatik gelir.
            Ücretsiz anahtarı <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noreferrer">themoviedb.org → Ayarlar → API</a> sayfasından alabilirsin.
          </p>
          <Field label="API Read Access Token ya da API anahtarı" wide>
            <input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} required />
          </Field>
          <div className="field wide row"><button className="btn primary" disabled={busy}>{busy ? 'Kontrol ediliyor…' : 'Kaydet'}</button></div>
        </form>
      )}
      {err && <p className="small" style={{ color: 'var(--danger)' }}>{err}</p>}
      <p className="small muted" style={{ marginBottom: 0 }}>This product uses the TMDB API but is not endorsed or certified by TMDB. Platform bilgisi JustWatch'tan gelir. IMDb puanları: Information courtesy of IMDb (<a href="https://www.imdb.com" target="_blank" rel="noreferrer">https://www.imdb.com</a>). Used with permission.</p>
    </div>
  );
}
