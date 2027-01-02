import { db } from '../db/db';
import { addSeason, hasEnded, syncSeriesProgress } from '../db/content';
import { saveTmdbKey, send, serverTmdb } from './server';
import { getConfig } from './sync';
import { normalize, timeout, today } from './text';
import type { AirEp, Airing } from '../db/types';

/* TMDB: film / dizi / belgesel bilgisi. Anahtar her cihazda yerel saklanır. */

export interface MediaHit {
  tmdbId: number;
  kind: 'movie' | 'tv';
  title: string;
  originalTitle?: string;
  year?: number;
  poster?: string;
  overview?: string;
  popularity?: number;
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
  airing?: Airing;
}

const IMG = 'https://image.tmdb.org/t/p/w342';

export async function getTmdbKey(): Promise<string | null> {
  return ((await db.local.get('tmdb'))?.value as string | undefined) ?? null;
}
export async function setTmdbKey(k: string | null) {
  if (k) await db.local.put({ key: 'tmdb', value: k.trim() });
  else await db.local.delete('tmdb');
}

/** Ne bu cihazda ne de sunucuda çalışan bir anahtar var. */
export class NoTmdb extends Error { constructor() { super('Film ve dizi araması için TMDB anahtarı gerekiyor.'); } }

/** Film ve dizi bilgisi bu cihazda nereden gelebilir. Sunucuda anahtar olmayabilir; o zaman istek NoTmdb verir. */
export async function tmdbReady(): Promise<boolean> {
  return !!(await getTmdbKey()) || (serverEmptyAt + 60_000 < Date.now() && !!(await getConfig()));
}
let serverEmptyAt = 0;

async function viaServer<T>(path: string, q: Record<string, string>): Promise<T> {
  if (Date.now() - serverEmptyAt < 60_000 || !(await getConfig())) throw new NoTmdb();
  const r = await send(`tmdb?${new URLSearchParams({ ...q, path })}`, { signal: timeout(15_000) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string; missing?: boolean };
  if (r.ok) return j;
  if (j.missing) { serverEmptyAt = Date.now(); throw new NoTmdb(); }
  throw new Error(j.error ?? `Sunucu hatası (${r.status}).`);
}

async function tmdb<T>(path: string, params: Record<string, string> = {}, key?: string): Promise<T> {
  const k = key ?? (await getTmdbKey());
  const q = { language: 'tr-TR', ...params };
  if (!k) return viaServer<T>(path, q);
  const isV4 = k.startsWith('ey'); // uzun "Read Access Token" (JWT); kısa olan v3 anahtarı
  let r: Response;
  try {
    r = await fetch(`https://api.themoviedb.org/3/${path}?${new URLSearchParams({ ...q, ...(isV4 ? {} : { api_key: k }) })}`, {
      headers: isV4 ? { Authorization: `Bearer ${k}`, accept: 'application/json' } : { accept: 'application/json' },
      signal: timeout(10_000),
    });
  } catch {
    // Bazı ağlarda TMDB'ye doğrudan ulaşılamıyor; sunucu üzerinden denenir
    if (!key) try { return await viaServer<T>(path, q); } catch { /* asıl hatayı söyle */ }
    throw new Error("TMDB'ye ulaşılamadı. İnternet bağlantını kontrol et.");
  }
  if (r.status === 401) {
    if (!key) try { return await viaServer<T>(path, q); } catch { /* asıl hatayı söyle */ }
    throw new Error('TMDB anahtarı geçersiz.');
  }
  if (!r.ok) throw new Error(`TMDB hatası (${r.status}).`);
  return r.json() as Promise<T>;
}

/** Bu cihazdaki anahtarı sunucuya bir kez iletir; öteki cihazlara ayrıca girmek gerekmez. */
export async function shareTmdbKey() {
  const k = await getTmdbKey();
  if (!k || !(await getConfig()) || (await db.local.get('tmdbShared'))?.value === k) return;
  await saveTmdbKey(k);
  serverEmptyAt = 0;
  await db.local.put({ key: 'tmdbShared', value: k });
}

/** Anahtarı bu cihazdan ve sunucudan kaldırır. */
export async function removeTmdbKey() {
  if (await getConfig()) await saveTmdbKey(null);
  await setTmdbKey(null);
  await db.local.delete('tmdbShared');
}

export type TmdbSource = 'device' | 'server' | null;
export async function tmdbSource(): Promise<TmdbSource> {
  if (await getTmdbKey()) return 'device';
  return (await getConfig()) && (await serverTmdb().catch(() => false)) ? 'server' : null;
}

export async function testTmdbKey(k: string) {
  await tmdb('configuration', {}, k.trim());
}

const yearOf = (d?: string) => (d && /^\d{4}/.test(d) ? Number(d.slice(0, 4)) : undefined);

interface SearchRes { results: { id: number; media_type?: string; title?: string; name?: string; original_title?: string; original_name?: string; release_date?: string; first_air_date?: string; poster_path?: string | null; overview?: string; popularity?: number }[] }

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
      popularity: r.popularity,
    }];
  });
}

/** TMDB "ı" ile "i"yi ayrı harf sayar. Türkçe harfsiz yazılanı ünlü uyumuna göre düzeltir: "yeralti" → "yeraltı". */
export function dotless(q: string): string {
  let back = false;
  return [...q.toLocaleLowerCase('tr')].map((c) => {
    if (c === ' ') back = false;
    else if (c === 'i') return back ? 'ı' : c;
    else if ('aıou'.includes(c)) back = true;
    else if ('eöü'.includes(c)) back = false;
    return c;
  }).join('');
}

/** Aranacak yazımlar: yazılan, "ı"lı hali ve ayrı yazılmış iki kelimenin bitişiği ("yer altı" → "yeraltı"). */
export function spellings(query: string): string[] {
  const q = query.trim().replace(/\s+/g, ' ');
  const words = q.split(' ');
  const all = [q, dotless(q), ...(words.length === 2 ? [dotless(words.join(''))] : [])];
  return all.filter((x, i) => all.findIndex((y) => y.toLocaleLowerCase('tr') === x.toLocaleLowerCase('tr')) === i);
}

const squash = (s?: string) => normalize(s).replace(/[^\p{L}\p{N}]+/gu, '');

/** 0: ad tam tutuyor, 1: o adla başlıyor, 2: diğerleri. */
export function matchTier(query: string, ...names: (string | undefined)[]): number {
  const q = squash(query);
  const all = names.map(squash);
  return all.includes(q) ? 0 : all.some((n) => n.startsWith(q)) ? 1 : 2;
}
const tierOf = (query: string, h: MediaHit) => matchTier(query, h.title, h.originalTitle);

/** Adı tam tutanlar en üstte, sonra o adla başlayanlar. Aynı adlılarda çok bilinen önce gelir; gerisi TMDB sırasıyla. */
export function rankHits(query: string, hits: MediaHit[]): MediaHit[] {
  return hits.map((h, i) => ({ h, i, s: tierOf(query, h) }))
    .sort((a, b) => a.s - b.s || (a.s === 0 ? (b.h.popularity ?? 0) - (a.h.popularity ?? 0) || (b.h.year ?? 0) - (a.h.year ?? 0) : 0) || a.i - b.i).map((x) => x.h);
}

export async function searchMedia(query: string, kind?: 'movie' | 'tv'): Promise<MediaHit[]> {
  // Film ve dizi ayrı aranır: karışık aramada kişiler ve filmler dizileri listeden düşürebiliyor.
  const kinds = kind ? [kind] : (['movie', 'tv'] as const);
  const find = async (k: 'movie' | 'tv', q: string, language: string) => mapSearch(await tmdb<SearchRes>(`search/${k}`, { query: q, include_adult: 'false', language }), k);
  const [typed, ...others] = spellings(query);
  const lists = (await Promise.all(kinds.map(async (k) => {
    // Türkçe ve İngilizce aramayı birlikte yap: Türkçe ad + (yoksa) İngilizce afiş
    const first = await Promise.allSettled([find(k, typed, 'tr-TR'), find(k, typed, 'en-US')]);
    // Adı tam tutan yoksa öteki yazımlar da aranır
    const exact = first.some((l) => l.status === 'fulfilled' && l.value.some((h) => tierOf(query, h) === 0));
    return exact ? first : [...first, ...(await Promise.allSettled(others.map((q) => find(k, q, 'tr-TR'))))];
  }))).flat();
  const ok = lists.flatMap((l) => (l.status === 'fulfilled' ? [l.value] : []));
  if (!ok.length) throw (lists[0] as PromiseRejectedResult).reason;
  const by = new Map<string, MediaHit>();
  // Listeler sırayla harmanlanır ki film ve diziler iç içe gelsin
  for (let i = 0; i < Math.max(...ok.map((l) => l.length)); i++) for (const l of ok) {
    const h = l[i];
    if (!h) continue;
    const id = `${h.kind}${h.tmdbId}`;
    by.set(id, by.has(id) ? { ...by.get(id)!, poster: by.get(id)!.poster ?? h.poster } : h);
  }
  return rankHits(query, [...by.values()]).slice(0, 20);
}

/** IMDb ya da TMDB bağlantılarındaki yapımlar. iPhone'dan paylaşınca birkaçı tek metinde gelebilir. */
export function mediaLinks(text: string): string[] {
  return [...new Set([...text.matchAll(/imdb\.com\/\S*?(tt\d{5,10})|themoviedb\.org\/((?:movie|tv)\/\d+)/gi)].map((m) => (m[1] ?? m[2]).toLowerCase()))].slice(0, 10);
}

interface FindRes { movie_results?: SearchRes['results']; tv_results?: SearchRes['results']; tv_episode_results?: { show_id: number }[] }

export async function findByLinks(links: string[]): Promise<MediaHit[]> {
  const one = async (kind: 'movie' | 'tv', id: string) => mapSearch({ results: [await tmdb<SearchRes['results'][number]>(`${kind}/${id}`)] }, kind);
  const all = await Promise.all(links.map(async (l) => {
    const [kind, id] = l.split('/');
    if (id) return one(kind as 'movie' | 'tv', id);
    const f = await tmdb<FindRes>(`find/${l}`, { external_source: 'imdb_id' });
    const hits = [...mapSearch({ results: f.movie_results ?? [] }, 'movie'), ...mapSearch({ results: f.tv_results ?? [] }, 'tv')];
    const show = f.tv_episode_results?.[0]?.show_id; // bölüm bağlantısı dizisini getirir
    return hits.length || !show ? hits : one('tv', String(show));
  }));
  return all.flat();
}

interface Credits { cast?: { name: string; order: number }[]; crew?: { name: string; job: string }[] }
interface Providers { results?: Record<string, { flatrate?: { provider_name: string }[]; free?: { provider_name: string }[]; ads?: { provider_name: string }[] }> }
interface Detail {
  id: number; title?: string; name?: string; original_title?: string; original_name?: string;
  release_date?: string; first_air_date?: string; runtime?: number; episode_run_time?: number[];
  genres?: { id: number; name: string }[]; poster_path?: string | null;
  created_by?: { name: string }[]; seasons?: { season_number: number; episode_count: number }[];
  credits?: Credits; 'watch/providers'?: Providers;
  status?: string;
  next_episode_to_air?: { air_date?: string; season_number: number; episode_number: number } | null;
  last_episode_to_air?: { air_date?: string; season_number: number; episode_number: number } | null;
  images?: { posters?: { file_path: string; iso_639_1: string | null; vote_average?: number }[] };
  networks?: { name: string }[]; production_companies?: { name: string }[];
}

const APPLE = /^apple\s*tv/i;
/** Apple'ın kendi yapımı mı? TMDB'nin Türkiye listesinde Apple TV çoğu kez yok (Silo'da yalnızca TV+ var), oysa kendi yapımları burada da orada yayında. */
const isApple = (d: { networks?: { name: string }[]; production_companies?: { name: string }[] }) =>
  !!d.networks?.some((n) => APPLE.test(n.name)) || !!d.production_companies?.some((c) => /^apple (original films|studios|tv)/i.test(c.name));

const airEp = (e?: { air_date?: string; season_number: number; episode_number: number } | null): AirEp | undefined =>
  e?.air_date ? { date: e.air_date, season: e.season_number, episode: e.episode_number } : undefined;

export function mapDetail(d: Detail, kind: 'movie' | 'tv', country = 'TR'): MediaDetails {
  const title = d.title ?? d.name ?? '';
  const orig = d.original_title ?? d.original_name;
  const prov = d['watch/providers']?.results?.[country];
  const providers = [...new Set([...(prov?.flatrate ?? []), ...(prov?.free ?? []), ...(prov?.ads ?? [])].map((p) => p.provider_name))];
  if (isApple(d) && !providers.some((p) => APPLE.test(p))) providers.unshift('Apple TV');
  const directors = (d.credits?.crew ?? []).filter((c) => c.job === 'Director').map((c) => c.name);
  return {
    title,
    originalTitle: orig && orig !== title ? orig : undefined,
    year: yearOf(d.release_date ?? d.first_air_date),
    creator: (kind === 'tv' ? (d.created_by ?? []).map((c) => c.name) : directors).slice(0, 3).join(', ') || undefined,
    cast: [...(d.credits?.cast ?? [])].sort((a, b) => a.order - b.order).slice(0, 6).map((c) => c.name).join(', ') || undefined,
    genre: d.genres?.map((g) => g.name).slice(0, 2).join(', ') || undefined,
    duration: kind === 'movie' ? d.runtime || undefined : d.episode_run_time?.[0] || undefined,
    poster: (() => {
      if (d.poster_path) return IMG + d.poster_path;
      const ps = d.images?.posters ?? [];
      const p = ps.find((x) => x.iso_639_1 === 'tr') ?? ps.find((x) => x.iso_639_1 === 'en') ?? ps[0];
      return p ? IMG + p.file_path : undefined;
    })(),
    providers,
    isDocumentary: !!d.genres?.some((g) => g.id === 99),
    seasons: (d.seasons ?? []).filter((s) => s.season_number > 0 && s.episode_count > 0)
      .map((s) => ({ season: s.season_number, episodes: s.episode_count })),
    tmdbId: `${kind}/${d.id}`,
    airing: kind === 'tv' ? {
      status: d.status,
      next: airEp(d.next_episode_to_air),
      lastAired: airEp(d.last_episode_to_air),
      checkedAt: new Date().toISOString(),
    } : undefined,
  };
}

export async function getMediaDetails(kind: 'movie' | 'tv', id: number): Promise<MediaDetails> {
  const d = await tmdb<Detail>(`${kind}/${id}`, { append_to_response: 'credits,watch/providers,images', include_image_language: 'tr,en,null' });
  return mapDetail(d, kind);
}

/** TMDB'den eklenmiş ama afişi olmayan kayıtların afişini (ve özgün adını) tamamlar. */
export async function backfillPosters() {
  if (!(await tmdbReady()) || !navigator.onLine) return;
  const rows = await db.contents.filter((c) => !!c.externalIds?.tmdb && (!c.coverUrl || c.originalTitle === undefined)).limit(30).toArray();
  for (const c of rows) {
    const [kind, id] = c.externalIds!.tmdb!.split('/');
    try {
      const d = await getMediaDetails(kind as 'movie' | 'tv', Number(id));
      const patch: { coverUrl?: string; originalTitle?: string } = {};
      if (!c.coverUrl && d.poster) patch.coverUrl = d.poster;
      if (c.originalTitle === undefined) patch.originalTitle = d.originalTitle ?? '';
      if (Object.keys(patch).length) await db.contents.update(c.id, patch);
    } catch { /* sonra tekrar dener */ }
  }
}

const ENDED = new Set(['Ended', 'Canceled']);

/** Takipteki dizilerin yayın bilgisini yeniler; yeni sezon/bölüm çıktıysa bölüm listesine ekler. */
export async function refreshAiring(force = false) {
  if (!(await tmdbReady()) || !navigator.onLine) return;
  const staleMs = 12 * 3600 * 1000;
  const rows = await db.contents.filter((c) =>
    c.type === 'series' && !!c.externalIds?.tmdb?.startsWith('tv/') && c.status !== 'dropped' &&
    (force || !c.airing || (!!c.airing.next && !c.airing.upcoming) || (!ENDED.has(c.airing.status ?? '') && Date.now() - Date.parse(c.airing.checkedAt) > staleMs)),
  ).limit(40).toArray();
  for (const c of rows) {
    try {
      const d = await getMediaDetails('tv', Number(c.externalIds!.tmdb!.split('/')[1]));
      for (const s of d.seasons) await addSeason(c.id, s.season, s.episodes); // yalnızca eksikleri ekler
      if (d.airing?.next) {
        try {
          const se = await tmdb<{ episodes?: { air_date?: string; episode_number: number; season_number: number; name?: string }[] }>(`tv/${c.externalIds!.tmdb!.split('/')[1]}/season/${d.airing.next.season}`);
          const todayIso = today();
          d.airing.upcoming = (se.episodes ?? []).filter((e) => e.air_date && e.air_date >= todayIso)
            .map((e) => ({ date: e.air_date!, season: e.season_number, episode: e.episode_number, name: e.name })).slice(0, 20);
        } catch { /* yalnızca sıradaki bölüm bilinir */ }
      }
      const patch: Partial<typeof c> = { airing: d.airing };
      // Bitmiş sayılan dizide yeni bölüm çıktıysa tekrar "devam ediyor"a al
      if (c.status === 'completed' && d.airing?.lastAired && hasUnwatchedAired(await episodesState(c.id), d.airing.lastAired)) patch.status = 'in_progress';
      await db.contents.update(c.id, patch);
      // Bütün bölümleri izlenmiş dizinin bittiği açıklandıysa tamamlandı say
      if (c.airing && !hasEnded(c.airing) && hasEnded(d.airing)) await syncSeriesProgress(c.id, true);
    } catch { /* sonra tekrar */ }
  }
}

async function episodesState(contentId: string) {
  const [eps, evs] = await Promise.all([
    db.episodes.where('contentId').equals(contentId).toArray(),
    db.watchEvents.where('contentId').equals(contentId).toArray(),
  ]);
  const watched = new Set(evs.map((e) => e.episodeId));
  return { eps, watched };
}

const le = (a: { season: number; number: number }, b: AirEp) => a.season < b.season || (a.season === b.season && a.number <= b.episode);

/** Yayınlanmış ama izlenmemiş bölüm var mı (yalnızca izlemeye başlanmış diziler için anlamlı). */
export function hasUnwatchedAired(st: { eps: { id: string; season: number; number: number }[]; watched: Set<string> }, lastAired?: AirEp) {
  if (!lastAired || st.watched.size === 0) return false;
  return st.eps.some((e) => le(e, lastAired) && !st.watched.has(e.id));
}

export function firstUnwatchedAired(st: { eps: { id: string; season: number; number: number }[]; watched: Set<string> }, lastAired?: AirEp) {
  if (!lastAired) return undefined;
  return [...st.eps].sort((a, b) => a.season - b.season || a.number - b.number).find((e) => le(e, lastAired) && !st.watched.has(e.id));
}

/* ---------- Keşif ve içerik sayfası ---------- */

export interface EpisodeInfo { number: number; name?: string; overview?: string; date?: string; /** dakika */ minutes?: number }

const BACKDROP = 'https://image.tmdb.org/t/p/w1280';

export async function getMediaExtras(kind: 'movie' | 'tv', id: number): Promise<{ overview?: string; backdrop?: string; similar: MediaHit[] }> {
  const d = await tmdb<{ overview?: string; backdrop_path?: string | null; recommendations?: SearchRes }>(`${kind}/${id}`, { append_to_response: 'recommendations' });
  let overview = d.overview?.trim();
  if (!overview) overview = (await tmdb<{ overview?: string }>(`${kind}/${id}`, { language: 'en-US' })).overview?.trim();
  return {
    overview: overview || undefined,
    backdrop: d.backdrop_path ? BACKDROP + d.backdrop_path : undefined,
    similar: mapSearch(d.recommendations ?? { results: [] }, kind).slice(0, 12),
  };
}

/** Yapımın IMDb kimliği ("tt…"); TMDB'de kayıtlı değilse boş. */
export async function getImdbId(tmdbId: string): Promise<string | undefined> {
  const d = await tmdb<{ external_ids?: { imdb_id?: string | null } }>(tmdbId, { append_to_response: 'external_ids' });
  return d.external_ids?.imdb_id?.match(/^tt\d{5,10}$/)?.[0];
}

export async function getSeason(id: number, season: number, language = 'tr-TR'): Promise<EpisodeInfo[]> {
  const s = await tmdb<{ episodes?: { episode_number: number; name?: string; overview?: string; air_date?: string; runtime?: number | null }[] }>(`tv/${id}/season/${season}`, { language });
  return (s.episodes ?? []).map((e) => ({ number: e.episode_number, name: e.name || undefined, overview: e.overview || undefined, date: e.air_date || undefined, minutes: e.runtime || undefined }));
}

/** TMDB kullanıcılarının bu hafta en çok ilgi gösterdikleri. */
export async function getWeekly(): Promise<MediaHit[]> {
  const key = 'tmdbWeekly';
  const hit = (await db.local.get(key))?.value as { at: number; items: MediaHit[] } | undefined;
  if (hit && Date.now() - hit.at < 864e5) return hit.items;
  try {
    const items = mapSearch(await tmdb<SearchRes>('trending/all/week')).slice(0, 16);
    await db.local.put({ key, value: { at: Date.now(), items } });
    return items;
  } catch { return hit?.items ?? []; }
}

export interface CastMember { name: string; character: string; photo: string }
interface CastRes { cast?: { name: string; order?: number; profile_path?: string | null; character?: string; roles?: { character?: string }[] }[] }

/** Fotoğrafı olan oyuncular. Seslendirenler alınmaz: çizim karakterin yerine başka bir yüz görünmesin. */
export function mapCast(j: CastRes): CastMember[] {
  return [...(j.cast ?? [])].sort((a, b) => (a.order ?? 999) - (b.order ?? 999)).flatMap((c) => {
    const role = c.roles?.find((r) => r.character)?.character ?? c.character;
    return role && c.profile_path && !/\((voice|ses)/i.test(role) ? [{ name: c.name, character: role.replace(/\s*\(.*?\)/g, '').split(' / ')[0], photo: `https://image.tmdb.org/t/p/w185${c.profile_path}` }] : [];
  }).slice(0, 80);
}

export interface StreamProvider { name: string; logo?: string }
interface StreamRow { provider_name: string; logo_path?: string | null; display_priority?: number }
interface StreamRes { results?: Record<string, { flatrate?: StreamRow[]; free?: StreamRow[]; ads?: StreamRow[] }> }

/** Aboneliğe dahil ya da ücretsiz platformlar. "… with Ads" ve "… Amazon Channel" gibi türevler tek platform sayılır. */
export function mapStreams(j: StreamRes, country = 'TR'): StreamProvider[] {
  const p = j.results?.[country];
  const out = new Map<string, StreamProvider>();
  for (const group of [p?.flatrate, p?.free, p?.ads]) {
    // Asıl platform türevinden önce gelsin ki logosu onunki olsun
    const rows = (group ?? []).map((r) => ({ r, name: r.provider_name.replace(/\s+((Standard |Basic )?with Ads|(Amazon|Apple TV) Channel)\s*$/i, '') }))
      .sort((a, b) => Number(a.name !== a.r.provider_name) - Number(b.name !== b.r.provider_name) || (a.r.display_priority ?? 999) - (b.r.display_priority ?? 999));
    for (const { r, name } of rows) if (r.logo_path && !out.has(name)) out.set(name, { name, logo: `https://image.tmdb.org/t/p/w92${r.logo_path}` });
  }
  return [...out.values()];
}

interface NetworkRes { origin_country?: string[]; networks?: { name: string; origin_country?: string }[]; production_companies?: { name: string }[] }

/** Türk dizisinin yayınlandığı Türk kanalları (NOW, Kanal D…). Yabancı dizide boş: oradaki kanal burada izlenmez. */
export function mapChannels(j: NetworkRes): StreamProvider[] {
  if (!j.origin_country?.includes('TR')) return [];
  return (j.networks ?? []).filter((n) => n.origin_country === 'TR').map((n) => ({ name: n.name }));
}

/** Dijital platformlar; Apple yapımında listede yoksa Apple TV başa eklenir (logosu uygulamadan gelir). */
export function withApple(j: NetworkRes, streams: StreamProvider[]): StreamProvider[] {
  return isApple(j) && !streams.some((s) => APPLE.test(s.name)) ? [{ name: 'Apple TV' }, ...streams] : streams;
}

/** Önce Türk dizisinin kanalı, sonra dijital platformlar. */
export async function getStreams(kind: 'movie' | 'tv', id: number): Promise<StreamProvider[]> {
  const j = await tmdb<NetworkRes & { 'watch/providers'?: StreamRes }>(`${kind}/${id}`, { append_to_response: 'watch/providers' });
  const streams = withApple(j, mapStreams(j['watch/providers'] ?? {}));
  const same = (a: string, b: string) => a.toLocaleLowerCase('tr') === b.toLocaleLowerCase('tr');
  return [...(kind === 'tv' ? mapChannels(j) : []).filter((c) => !streams.some((s) => same(s.name, c.name))), ...streams];
}

export async function getCredits(kind: 'movie' | 'tv', id: number): Promise<CastMember[]> {
  return mapCast(await tmdb<CastRes>(`${kind}/${id}/${kind === 'tv' ? 'aggregate_credits' : 'credits'}`));
}

/** Cevapta adı geçen karakterler, geçiş sırasıyla. Adı başkasıyla aynı olanda tam ad aranır. */
export function castIn(answer: string, cast: CastMember[]): CastMember[] {
  const words = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const text = ` ${words(answer).join(' ')} `;
  const first = (m: CastMember) => words(m.character)[0] ?? '';
  return cast.map((m) => {
    const f = first(m);
    const unique = f.length > 2 && cast.filter((x) => first(x) === f).length === 1;
    return { m, at: text.indexOf(` ${unique ? f : words(m.character).join(' ')} `) };
  }).filter((x) => x.at >= 0 && first(x.m)).sort((a, b) => a.at - b.at).slice(0, 10).map((x) => x.m);
}
