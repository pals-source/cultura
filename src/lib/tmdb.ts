import { db } from '../db/db';

/* TMDB: film / dizi / belgesel bilgisi. Anahtar her cihazda yerel saklanır. */

export interface MediaHit {
  tmdbId: number;
  kind: 'movie' | 'tv';
  title: string;
  originalTitle?: string;
  year?: number;
  poster?: string;
  overview?: string;
}

export interface MediaDetails {
  title: string;
  originalTitle?: string;
  year?: number;
  creator?: string;
  cast?: string;
  genre?: string;
  duration?: number;
  poster?: string;
  providers: string[];
  isDocumentary: boolean;
  seasons: { season: number; episodes: number }[];
  tmdbId: string;
}

const IMG = 'https://image.tmdb.org/t/p/w342';

export async function getTmdbKey(): Promise<string | null> {
  return ((await db.local.get('tmdb'))?.value as string | undefined) ?? null;
}
export async function setTmdbKey(k: string | null) {
  if (k) await db.local.put({ key: 'tmdb', value: k.trim() });
  else await db.local.delete('tmdb');
}

async function tmdb<T>(path: string, params: Record<string, string> = {}, key?: string): Promise<T> {
  const k = key ?? (await getTmdbKey());
  if (!k) throw new Error('TMDB anahtarı girilmemiş (Ayarlar → Film ve dizi bilgisi).');
  const isV4 = k.startsWith('ey'); // uzun "Read Access Token" (JWT); kısa olan v3 anahtarı
  const q = new URLSearchParams({ language: 'tr-TR', ...params, ...(isV4 ? {} : { api_key: k }) });
  const r = await fetch(`https://api.themoviedb.org/3/${path}?${q}`, {
    headers: isV4 ? { Authorization: `Bearer ${k}`, accept: 'application/json' } : { accept: 'application/json' },
  });
  if (r.status === 401) throw new Error('TMDB anahtarı geçersiz.');
  if (!r.ok) throw new Error(`TMDB hatası (${r.status}).`);
  return r.json() as Promise<T>;
}

export async function testTmdbKey(k: string) {
  await tmdb('configuration', {}, k.trim());
}

const yearOf = (d?: string) => (d && /^\d{4}/.test(d) ? Number(d.slice(0, 4)) : undefined);

interface SearchRes { results: { id: number; media_type?: string; title?: string; name?: string; original_title?: string; original_name?: string; release_date?: string; first_air_date?: string; poster_path?: string | null; overview?: string }[] }

export function mapSearch(j: SearchRes, kind?: 'movie' | 'tv'): MediaHit[] {
  return (j.results ?? []).flatMap((r) => {
    const k = (kind ?? r.media_type) as 'movie' | 'tv';
    if (k !== 'movie' && k !== 'tv') return [];
    const title = r.title ?? r.name ?? '';
    const orig = r.original_title ?? r.original_name;
    return [{
      tmdbId: r.id, kind: k, title,
      originalTitle: orig && orig !== title ? orig : undefined,
      year: yearOf(r.release_date ?? r.first_air_date),
      poster: r.poster_path ? IMG + r.poster_path : undefined,
      overview: r.overview,
    }];
  });
}

export async function searchMedia(query: string, kind?: 'movie' | 'tv'): Promise<MediaHit[]> {
  const query2 = query.trim();
  let j = await tmdb<SearchRes>(kind ? `search/${kind}` : 'search/multi', { query: query2, include_adult: 'false' });
  // Türkçe karşılığı olmayan yapımlar için dil filtresi olmadan tekrar dene
  if (!j.results?.length) j = await tmdb<SearchRes>(kind ? `search/${kind}` : 'search/multi', { query: query2, include_adult: 'false', language: 'en-US' });
  return mapSearch(j, kind).slice(0, 12);
}

interface Credits { cast?: { name: string; order: number }[]; crew?: { name: string; job: string }[] }
interface Providers { results?: Record<string, { flatrate?: { provider_name: string }[]; free?: { provider_name: string }[]; ads?: { provider_name: string }[] }> }
interface Detail {
  id: number; title?: string; name?: string; original_title?: string; original_name?: string;
  release_date?: string; first_air_date?: string; runtime?: number; episode_run_time?: number[];
  genres?: { id: number; name: string }[]; poster_path?: string | null;
  created_by?: { name: string }[]; seasons?: { season_number: number; episode_count: number }[];
  credits?: Credits; 'watch/providers'?: Providers;
}

export function mapDetail(d: Detail, kind: 'movie' | 'tv', country = 'TR'): MediaDetails {
  const title = d.title ?? d.name ?? '';
  const orig = d.original_title ?? d.original_name;
  const prov = d['watch/providers']?.results?.[country];
  const providers = [...new Set([...(prov?.flatrate ?? []), ...(prov?.free ?? []), ...(prov?.ads ?? [])].map((p) => p.provider_name))];
  const directors = (d.credits?.crew ?? []).filter((c) => c.job === 'Director').map((c) => c.name);
  return {
    title,
    originalTitle: orig && orig !== title ? orig : undefined,
    year: yearOf(d.release_date ?? d.first_air_date),
    creator: (kind === 'tv' ? (d.created_by ?? []).map((c) => c.name) : directors).slice(0, 3).join(', ') || undefined,
    cast: [...(d.credits?.cast ?? [])].sort((a, b) => a.order - b.order).slice(0, 6).map((c) => c.name).join(', ') || undefined,
    genre: d.genres?.map((g) => g.name).slice(0, 2).join(', ') || undefined,
    duration: kind === 'movie' ? d.runtime || undefined : d.episode_run_time?.[0] || undefined,
    poster: d.poster_path ? IMG + d.poster_path : undefined,
    providers,
    isDocumentary: !!d.genres?.some((g) => g.id === 99),
    seasons: (d.seasons ?? []).filter((s) => s.season_number > 0 && s.episode_count > 0)
      .map((s) => ({ season: s.season_number, episodes: s.episode_count })),
    tmdbId: `${kind}/${d.id}`,
  };
}

export async function getMediaDetails(kind: 'movie' | 'tv', id: number): Promise<MediaDetails> {
  const d = await tmdb<Detail>(`${kind}/${id}`, { append_to_response: 'credits,watch/providers' });
  return mapDetail(d, kind);
}
