import { db } from '../db/db';
import { normalize } from './text';
import { getBookInfo } from './extras';
import { getTmdbKey, searchMedia } from './tmdb';
import { fetchTrends } from './server';
import seed from './trends.seed.json';

/* Sosyal medyada konuşulan yapımlar. Uygulamayla gelen kaynaklı liste, AI açıksa haftalık tazelenir. */

export type SuggestType = 'film' | 'series' | 'book';
export interface Suggestion {
  type: SuggestType;
  title: string;
  local?: string;
  creator?: string;
  year?: number;
  /** Neden konuşuluyor (spoilersız) */
  why?: string;
  /** Biliniyorsa doğrudan TMDB kimliği */
  tmdbId?: number;
  poster?: string;
  overview?: string;
}
export interface TrendGroup { id: string; title: string; place: string; source: { name: string; url: string }; items: Suggestion[] }
export interface Trends { at: string; groups: TrendGroup[] }

export const SEED = seed as Trends;
const WEEK = 7 * 864e5;

export async function getTrends(): Promise<Trends> {
  const cached = (await db.local.get('trends'))?.value as Trends | undefined;
  return cached?.groups?.length && cached.at > SEED.at ? cached : SEED;
}

/** Liste bir haftadan eskiyse ve AI açıksa sunucudan yenisini ister; olmazsa eldeki liste kalır. */
export async function refreshTrends(force = false): Promise<Trends | null> {
  const cur = await getTrends();
  if (!force && Date.now() - Date.parse(cur.at) < WEEK) return null;
  const t = await fetchTrends(force);
  if (!t.groups?.length) return null;
  await db.local.put({ key: 'trends', value: t });
  return t;
}

/** Eldeki bilgi korunur, yalnızca boş alanlar tamamlanır. */
const fill = (s: Suggestion, more: Partial<Suggestion>): Suggestion => ({ ...more, ...Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)) } as Suggestion);

export const suggestionKey = (s: Suggestion) => `${s.type}:${normalize(s.title)}:${s.year ?? ''}`;

/** Yalnızca aynı ada (ve varsa yakın yıla) sahip sonucu kabul eder; benzer isimli başka yapımı göstermektense boş döner. */
export function bestMatch<T extends { title: string; originalTitle?: string; year?: number }>(s: Pick<Suggestion, 'title' | 'local' | 'year'>, hits: T[]): T | undefined {
  const names = [s.title, s.local].filter(Boolean).map(normalize);
  const same = hits.filter((h) => [h.title, h.originalTitle].filter(Boolean).some((t) => names.includes(normalize(t)!)));
  if (!s.year) return same[0];
  return same.find((h) => h.year !== undefined && Math.abs(h.year - s.year!) <= 1) ?? same.find((h) => h.year === undefined);
}

/** Afiş ve konu bilgisini tamamlar; sonuç cihazda saklanır. */
export async function resolveSuggestion(s: Suggestion): Promise<Suggestion> {
  if (s.poster && s.overview) return s;
  const key = `res:${suggestionKey(s)}`;
  const hit = (await db.local.get(key))?.value as Partial<Suggestion> | undefined;
  if (hit) return fill(s, hit);
  let found: Partial<Suggestion> | undefined;
  if (s.type === 'book') {
    const b = await getBookInfo(s.title, s.creator);
    if (b) found = { poster: b.cover, overview: b.description };
  } else if (await getTmdbKey()) {
    const m = bestMatch(s, await searchMedia(s.title, s.type === 'series' ? 'tv' : 'movie'));
    if (m) found = { tmdbId: m.tmdbId, poster: m.poster, overview: m.overview || undefined, local: s.local ?? (m.originalTitle ? m.title : undefined) };
  }
  if (!found) return s;
  await db.local.put({ key, value: found });
  return fill(s, found);
}
