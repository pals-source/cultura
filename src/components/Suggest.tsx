import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db } from '../db/db';
import { createContent } from '../db/content';
import { createFromBook, createFromMedia } from '../db/quickAdd';
import { CONTENT_TYPES, type Content, type Status } from '../db/types';
import { searchBooks } from '../lib/books';
import { displayTitle, normalize, today } from '../lib/text';
import { getMediaDetails, type MediaHit } from '../lib/tmdb';
import { bestMatch, resolveSuggestion, suggestionKey, type Suggestion } from '../lib/trends';
import { ImdbLine } from './Imdb';
import { More, Poster, Sheet } from './ui';

export const fromHit = (h: MediaHit): Suggestion => ({
  type: h.kind === 'tv' ? 'series' : 'film', title: h.originalTitle ?? h.title, local: h.originalTitle ? h.title : undefined,
  year: h.year, tmdbId: h.tmdbId, poster: h.poster, overview: h.overview,
});

/** Afiş ve konuları sırayla tamamlar; geldikçe ekranda belirir. Uzun listelerde yalnızca afişi eksik olanlar aranır. */
export function useResolved(items: Suggestion[], posterOnly = false): Suggestion[] {
  const [map, setMap] = useState<Record<string, Suggestion>>({});
  const keys = items.map(suggestionKey).join('|');
  useEffect(() => {
    let live = true;
    (async () => {
      for (const s of items) {
        if (!live) return;
        if (posterOnly && s.poster) continue;
        try { const r = await resolveSuggestion(s); if (live && r !== s) setMap((m) => ({ ...m, [suggestionKey(s)]: r })); } catch { /* bilgisi olmadan da gösterilir */ }
      }
    })();
    return () => { live = false; };
  }, [keys]); // eslint-disable-line react-hooks/exhaustive-deps
  return items.map((s) => ({ ...(map[suggestionKey(s)] ?? s), why: s.why }));
}

export function findOwned(contents: Content[] | undefined, s: Suggestion) {
  return contents?.find((c) => (s.tmdbId && c.externalIds?.tmdb === `${s.type === 'series' ? 'tv' : 'movie'}/${s.tmdbId}`)
    || ((c.type === s.type || (s.type === 'film' && c.type === 'documentary')) && [c.title, c.originalTitle].some((t) => t && [s.title, s.local].some((x) => x && normalize(x) === normalize(t)))
      && (!c.year || !s.year || Math.abs(c.year - s.year) <= 1)));
}

export async function addSuggestion(s: Suggestion, status: Status): Promise<string> {
  if (s.type === 'book') {
    const hit = bestMatch(s, (await searchBooks([s.title, s.creator].filter(Boolean).join(' ')).catch(() => [])).map((h) => ({ ...h, title: h.title.split(':')[0], full: h })));
    if (hit) return createFromBook({ ...hit.full, cover: hit.full.cover ?? s.poster }, 'physical', status);
  } else if (s.tmdbId) {
    const d = await getMediaDetails(s.type === 'series' ? 'tv' : 'movie', s.tmdbId);
    return createFromMedia(d, s.type === 'series' ? 'series' : d.isDocumentary ? 'documentary' : 'film', status);
  }
  return createContent({
    type: s.type, title: s.local ?? s.title, originalTitle: s.local ? s.title : undefined, creator: s.creator, year: s.year,
    coverUrl: s.poster, status, progress: 0, endDate: status === 'completed' ? today() : undefined,
  });
}

/** Bir öneriye dokununca açılan tanıtım: konu, neden önerildiği, tek dokunuşla ekleme. */
export function SuggestionSheet({ s: raw, source, onRemove, onClose }: { s: Suggestion; source?: { name: string; url: string }; onRemove?: () => void; onClose: () => void }) {
  const nav = useNavigate();
  const one = useMemo(() => [raw], [raw]);
  const [s] = useResolved(one);
  const contents = useLiveQuery(() => db.contents.toArray(), []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const owned = findOwned(contents, s);
  const t = displayTitle({ title: s.local ?? s.title, originalTitle: s.title });

  async function add(status: Status) {
    setBusy(true); setErr('');
    try { const id = await addSuggestion(s, status); if (status !== 'planned') { onClose(); nav(`/arsiv/${id}`); } }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <Sheet title={CONTENT_TYPES[s.type]} onClose={onClose}>
      <div className="stack">
        <div style={{ display: 'flex', gap: 16, alignItems: 'flex-end' }}>
          <Poster src={s.poster} title={t.main} type={s.type} className="mid" />
          <div style={{ minWidth: 0 }}>
            <h2 style={{ marginBottom: 2 }}>{t.main}{t.sub && <span className="subtitle">{t.sub}</span>}</h2>
            <p className="muted small" style={{ margin: 0 }}>{[s.creator, s.year].filter(Boolean).join(' · ')}</p>
            {s.type !== 'book' && s.tmdbId && <ImdbLine tmdbId={`${s.type === 'series' ? 'tv' : 'movie'}/${s.tmdbId}`} />}
          </div>
        </div>
        {owned ? (
          <button className="btn primary block" onClick={() => { onClose(); nav(`/arsiv/${owned.id}`); }}>Arşivinde, aç</button>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            <button className="btn primary block" disabled={busy} onClick={() => add('planned')}>{busy ? 'Ekleniyor…' : 'Listeme ekle'}</button>
            <button className="btn block" disabled={busy} onClick={() => add('completed')}>{s.type === 'book' ? 'Okudum' : 'İzledim'}</button>
          </div>
        )}
        {err && <p className="error" role="alert">{err}</p>}
        {s.why && <div className="card"><h3>Neden önerildi?</h3><p className="prose" style={{ marginTop: 4 }}>{s.why}</p>
          {source && <p className="source">Kaynak: <a href={source.url} target="_blank" rel="noreferrer">{source.name}</a></p>}</div>}
        {s.overview ? <div className="card"><h3>Konusu</h3><More text={s.overview} lines={7} /><p className="source">Kaynak: {s.type === 'book' ? 'Google Books' : 'TMDB'}</p></div>
          : <p className="muted small" style={{ margin: 0 }}>Bunun için kayıtlı bir konu özeti bulunamadı.</p>}
        {onRemove && <button className="btn danger block" onClick={() => { onRemove(); onClose(); }}>Bu öneriyi listeden çıkar</button>}
      </div>
    </Sheet>
  );
}
