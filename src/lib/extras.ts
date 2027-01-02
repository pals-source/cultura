import { db } from '../db/db';
import type { Content } from '../db/types';
import { normalize } from './text';
import { getCredits, getMediaExtras, getSeason, getStreams, type CastMember, type EpisodeInfo, type MediaHit, type StreamProvider } from './tmdb';

/* İçerik sayfasının ek bilgisi: konu özeti, arka plan görseli, benzerleri. Cihazda önbelleklenir, senkrona girmez. */

export interface Extras { overview?: string; source?: { name: string; url: string }; backdrop?: string; similar: MediaHit[]; at: number }

const FRESH = 14 * 864e5;

interface GInfo { title?: string; description?: string; infoLink?: string; imageLinks?: { thumbnail?: string }; language?: string; authors?: string[] }
export interface BookInfo { description?: string; cover?: string; url?: string }

const strip = (h: string) => h.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();

/** Aynı adlı sonuçlardan açıklaması olanı, varsa Türkçesini seçer. */
export function pickBook(items: { volumeInfo?: GInfo }[], title: string): BookInfo | undefined {
  const t = normalize(title);
  const same = items.map((i) => i.volumeInfo).filter((v): v is GInfo => !!v?.title && (normalize(v.title) === t || normalize(v.title).startsWith(t + ':') || t.startsWith(normalize(v.title) + ':')));
  if (!same.length) return undefined;
  const d = same.find((v) => v.description && v.language === 'tr') ?? same.find((v) => v.description);
  const cover = (d?.imageLinks ?? same.find((v) => v.imageLinks)?.imageLinks)?.thumbnail;
  return { description: d?.description ? strip(d.description) : undefined, cover: cover?.replace(/^http:/, 'https:').replace('&edge=curl', ''), url: d?.infoLink?.replace(/^http:/, 'https:') };
}

export async function getBookInfo(title: string, author?: string): Promise<BookInfo | undefined> {
  const q = `intitle:"${title}"${author ? ` inauthor:"${author.split(',')[0]}"` : ''}`;
  const r = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=10&printType=books`);
  if (!r.ok) throw new Error(`Google Books ${r.status}`);
  return pickBook(((await r.json()) as { items?: { volumeInfo?: GInfo }[] }).items ?? [], title);
}

const WIKI = 'https://tr.wikipedia.org';
/** Türkçe Vikipedi'de başlığı birebir (parantezli açıklama hariç) tutan ve türü uyan madde. */
async function wikiSummary(c: Pick<Content, 'title' | 'creator' | 'type'>) {
  const hint = { book: 'kitap roman', film: 'film', series: 'dizi', documentary: 'belgesel', article: '', podcast: 'podcast' }[c.type];
  const p = new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: `${c.title} ${hint}`, gsrlimit: '5', prop: 'extracts|info', exintro: '1', explaintext: '1', exlimit: '5', inprop: 'url', format: 'json', formatversion: '2', origin: '*' });
  const r = await fetch(`${WIKI}/w/api.php?${p}`);
  if (!r.ok) return undefined;
  const pages = ((await r.json()) as { query?: { pages?: { title: string; extract?: string; fullurl?: string }[] } }).query?.pages ?? [];
  const kind = { book: /kitap|roman|eser|öykü|şiir/i, film: /film/i, series: /dizi/i, documentary: /belgesel|film|dizi/i, article: /./, podcast: /podcast/i }[c.type];
  const m = pages.find((x) => normalize(x.title.replace(/\s*\(.*\)$/, '')) === normalize(c.title) && (x.extract?.length ?? 0) > 80 && kind.test(x.extract!.slice(0, 400)));
  return m ? { overview: m.extract!, source: { name: 'Vikipedi', url: m.fullurl ?? WIKI } } : undefined;
}

export async function getExtras(c: Content): Promise<Extras> {
  const key = `extras:${c.id}:${c.externalIds?.tmdb ?? ''}`;
  const hit = (await db.local.get(key))?.value as Extras | undefined;
  if (hit && Date.now() - hit.at < FRESH) return hit;
  let out: Extras = { similar: [], at: Date.now() };
  let failed = false;
  try {
    if (c.externalIds?.tmdb) {
      const [kind, id] = c.externalIds.tmdb.split('/') as ['movie' | 'tv', string];
      const m = await getMediaExtras(kind, Number(id));
      out = { ...out, ...m, source: m.overview ? { name: 'TMDB', url: `https://www.themoviedb.org/${kind}/${id}` } : undefined };
    } else if (c.type === 'book') {
      const b = await getBookInfo(c.title, c.creator);
      if (b?.description) out = { ...out, overview: b.description, source: { name: 'Google Books', url: b.url ?? 'https://books.google.com' } };
    }
  } catch { failed = true; }
  if (!out.overview) { try { out = { ...out, ...(await wikiSummary(c)) }; } catch { failed = true; } }
  if (!failed) await db.local.put({ key, value: out }); else if (hit) return hit;
  return out;
}

export async function getSeasonInfo(c: Content, season: number): Promise<EpisodeInfo[]> {
  const id = c.externalIds?.tmdb?.match(/^tv\/(\d+)$/)?.[1];
  if (!id) return [];
  const key = `season:${id}:${season}`;
  const hit = (await db.local.get(key))?.value as { at: number; eps: EpisodeInfo[]; v?: number } | undefined;
  // v yoksa bölüm süreleri eklenmeden önce kaydedilmiştir; beklemeden yenilenir
  if (hit?.v === 1 && Date.now() - hit.at < 2 * 864e5) return hit.eps;
  try {
    const eps = await getSeason(Number(id), season);
    await db.local.put({ key, value: { at: Date.now(), eps, v: 1 } });
    return eps;
  } catch { return hit?.eps ?? []; }
}

/** Oyuncu kadrosu; TMDB kaydı olmayan içerikte boş. */
export async function getCast(c: Content): Promise<CastMember[]> {
  const m = c.externalIds?.tmdb?.match(/^(tv|movie)\/(\d+)$/);
  if (!m) return [];
  const key = `cast2:${m[0]}`;
  const hit = (await db.local.get(key))?.value as { at: number; cast: CastMember[] } | undefined;
  if (hit && Date.now() - hit.at < FRESH) return hit.cast;
  try {
    const cast = await getCredits(m[1] as 'movie' | 'tv', Number(m[2]));
    await db.local.put({ key, value: { at: Date.now(), cast } });
    return cast;
  } catch { return hit?.cast ?? []; }
}

/** Türkiye'de yayınlandığı kanal ve platformlar, varsa logoları. Platformlar değiştiği için üç günde bir yenilenir. */
export async function getPlatforms(tmdbId: string | undefined): Promise<StreamProvider[]> {
  const m = tmdbId?.match(/^(tv|movie)\/(\d+)$/);
  if (!m) return [];
  const key = `streams3:${m[0]}`;
  const hit = (await db.local.get(key))?.value as { at: number; items: StreamProvider[] } | undefined;
  if (hit && Date.now() - hit.at < 3 * 864e5) return hit.items;
  try {
    const items = await getStreams(m[1] as 'movie' | 'tv', Number(m[2]));
    await db.local.put({ key, value: { at: Date.now(), items } });
    return items;
  } catch { return hit?.items ?? []; }
}
