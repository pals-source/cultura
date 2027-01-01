import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getMediaDetails, getTmdbKey, searchMedia, type MediaDetails, type MediaHit } from '../lib/tmdb';

export default function MediaLookup({ kind, onPick, onManual }: { kind?: 'movie' | 'tv'; onPick: (d: MediaDetails) => void; onManual: (title: string) => void }) {
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<MediaHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => { getTmdbKey().then((k) => setHasKey(!!k)); }, []);

  async function run() {
    if (!q.trim()) return;
    setBusy(true); setErr(''); setHits(null);
    try {
      const r = await searchMedia(q, kind);
      setHits(r);
      if (!r.length) setErr('TMDB\'de sonuç bulunamadı.');
    } catch (e) {
      const m = (e as Error).message;
      setErr(e instanceof TypeError ? `TMDB'ye ulaşılamadı (${m}). İnternet bağlantını kontrol et.` : m);
    } finally { setBusy(false); }
  }

  async function pick(h: MediaHit) {
    setBusy(true); setErr('');
    try { onPick(await getMediaDetails(h.kind, h.tmdbId)); setHits(null); setQ(''); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  if (hasKey === null) return null;
  if (!hasKey) return (
    <p className="lookup field wide small" style={{ margin: 0 }}>
      Film ve dizi bilgilerini otomatik doldurmak için <Link to="/ayarlar/film-dizi">Ayarlar</Link>'dan TMDB anahtarını gir.
    </p>
  );

  return (
    <div className="lookup field wide">
      <span>{kind === 'tv' ? 'Diziyi bul' : kind === 'movie' ? 'Filmi bul' : 'Film ya da dizi bul'}</span>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Başlık yaz…" enterKeyHint="search"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } }} />
        <button type="button" className="btn" onClick={run} disabled={busy}>{busy ? '…' : 'Ara'}</button>
      </div>
      {err && <p className="small" style={{ margin: '4px 0 0', color: 'var(--danger)' }}>{err}</p>}
      {(err || hits) && q.trim() && (
        <button type="button" className="btn" style={{ marginTop: 6 }} onClick={() => { onManual(q.trim()); setHits(null); setErr(''); }}>
          “{q.trim()}” adıyla elle ekle
        </button>
      )}
      {hits && hits.length > 0 && (
        <div className="hits">
          {hits.map((h) => (
            <button type="button" key={`${h.kind}${h.tmdbId}`} className="hit" onClick={() => pick(h)} disabled={busy}>
              {h.poster ? <img src={h.poster} alt="" loading="lazy" /> : <span className="cover-ph" />}
              <span>
                <b>{h.title}</b>{h.year ? ` (${h.year})` : ''}
                <span className="small muted" style={{ display: 'block' }}>
                  {[!kind && (h.kind === 'tv' ? 'Dizi' : 'Film'), h.originalTitle].filter(Boolean).join(' · ')}
                </span>
                {h.overview && <span className="small muted clamp2">{h.overview}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
      <span className="small muted" style={{ marginTop: 6 }}>Veriler TMDB'den alınır.</span>
    </div>
  );
}
