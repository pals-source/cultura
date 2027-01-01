import { db } from '../db/db';
import { fetchRatings } from './server';
import { getImdbId } from './tmdb';

/* IMDb puanları. Cihazda saklanır, senkrona girmez. Aynı anda istenenler tek istekte toplanır. */

export interface ImdbInfo { at: number; /** TMDB'de IMDb kaydı yoksa boş */ id?: string; rating?: number; votes?: number }

export const imdbKey = (tmdbId: string) => `imdb:${tmdbId}`;
const FRESH = 3 * 864e5;

let queue = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;
let busy = false;
/** Sunucuya ya da TMDB'ye ulaşılamayınca bir süre yeniden denenmez. */
let pausedUntil = 0;

/** Puan yoksa ya da eskidiyse sıraya alır; gelince db.local'a yazılır. */
export function wantRating(tmdbId: string) {
  if (!/^(tv|movie)\/\d+$/.test(tmdbId)) return;
  queue.add(tmdbId);
  schedule();
}
function schedule() {
  if (!timer && !busy) timer = setTimeout(() => { timer = undefined; flush().catch(() => {}); }, 60);
}

async function flush() {
  const ids = [...queue];
  queue = new Set();
  if (Date.now() < pausedUntil) return;
  busy = true;
  try { await loadRatings(ids); }
  catch { pausedUntil = Date.now() + 60_000; }
  finally { busy = false; if (queue.size) schedule(); }
}

export async function loadRatings(tmdbIds: string[]) {
  const saved = (await db.local.bulkGet(tmdbIds.map(imdbKey))).map((r) => r?.value as ImdbInfo | undefined);
  const stale = tmdbIds.map((tmdbId, i) => ({ tmdbId, old: saved[i] })).filter(({ old }) => !old || Date.now() - old.at > FRESH);
  for (let i = 0; i < stale.length; i += 10) {
    const part = await Promise.all(stale.slice(i, i + 10).map(async ({ tmdbId, old }) => ({ tmdbId, id: old?.id ?? (await getImdbId(tmdbId)) })));
    const ids = part.flatMap((p) => p.id ?? []);
    const ratings = ids.length ? await fetchRatings(ids) : {};
    await db.local.bulkPut(part.map(({ tmdbId, id }) => {
      const r = id ? ratings[id] : undefined;
      return { key: imdbKey(tmdbId), value: { at: Date.now(), id, rating: r?.[0], votes: r?.[1] } satisfies ImdbInfo };
    }));
  }
}

export const ratingText = (n: number) => n.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
