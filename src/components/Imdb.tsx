import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { db } from '../db/db';
import { imdbKey, ratingText, wantRating, type ImdbInfo } from '../lib/imdb';

function useImdb(tmdbId?: string): ImdbInfo | undefined {
  useEffect(() => { if (tmdbId) wantRating(tmdbId); }, [tmdbId]);
  return useLiveQuery(async () => (tmdbId ? ((await db.local.get(imdbKey(tmdbId)))?.value as ImdbInfo | undefined) : undefined), [tmdbId]);
}

/** Afişin köşesindeki küçük puan. Puan yoksa hiçbir şey görünmez. */
export function ImdbBadge({ tmdbId }: { tmdbId?: string }) {
  const r = useImdb(tmdbId)?.rating;
  return r ? <span className="imdb-badge"><b>IMDb</b> {ratingText(r)}</span> : null;
}

/** Sayfadaki puan satırı; IMDb sayfasını açar. */
export function ImdbLine({ tmdbId }: { tmdbId?: string }) {
  const i = useImdb(tmdbId);
  if (!i?.rating) return null;
  return (
    <p className="hero-meta"><a className="imdb-line" href={`https://www.imdb.com/title/${i.id}/`} target="_blank" rel="noreferrer">
      <b className="imdb-mark">IMDb</b><strong>{ratingText(i.rating)}</strong>{!!i.votes && <span>{i.votes.toLocaleString('tr-TR')} oy</span>}
    </a></p>
  );
}
