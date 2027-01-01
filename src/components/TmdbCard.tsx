import { useEffect, useState } from 'react';
import { getTmdbKey, setTmdbKey, testTmdbKey } from '../lib/tmdb';
import { Field } from './ui';

export default function TmdbCard() {
  const [has, setHas] = useState<boolean | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { getTmdbKey().then((k) => setHas(!!k)); }, []);
  if (has === null) return null;

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Film ve dizi bilgisi</h2>
      {has ? (
        <div className="spread">
          <span className="small">TMDB bağlı. Afişler, konular ve bölüm adları buradan gelir.</span>
          <button className="btn danger" onClick={async () => { await setTmdbKey(null); setHas(false); }}>Kaldır</button>
        </div>
      ) : (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setErr('');
          try { await testTmdbKey(key); await setTmdbKey(key); setHas(true); setKey(''); }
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
          {err && <p className="small field wide" style={{ color: 'var(--danger)', margin: 0 }}>{err}</p>}
        </form>
      )}
      <p className="small muted" style={{ marginBottom: 0 }}>This product uses the TMDB API but is not endorsed or certified by TMDB. Platform bilgisi JustWatch'tan gelir.</p>
    </div>
  );
}
