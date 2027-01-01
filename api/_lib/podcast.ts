import { AiError, type MediaPart, uploadMedia } from './ai.js';

/* Podcast bölümü: Apple'ın herkese açık kataloğundan ses dosyası bulunur. Spotify sesi vermediği için aynı bölüm Apple'da aranır. */

export interface PodcastEpisode { audio: string; title: string; show: string; cover?: string; about: string; minutes?: number }
interface Hit { trackId?: number; trackName?: string; collectionName?: string; episodeUrl?: string; artworkUrl600?: string; artworkUrl160?: string; description?: string; shortDescription?: string; trackTimeMillis?: number }

const MAX_MINUTES = 110;
const MAX_BYTES = 200_000_000;
const plain = (s = '') => s.toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]/gu, '');

async function itunes(path: string): Promise<Hit[]> {
  const r = await fetch(`https://itunes.apple.com/${path}`, { signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!r?.ok) throw new AiError('Apple Podcasts şu an yanıt vermiyor. Biraz sonra yeniden dene.');
  return ((await r.json()) as { results?: Hit[] }).results ?? [];
}

const toEpisode = (x: Hit): PodcastEpisode => ({
  audio: x.episodeUrl!, title: x.trackName ?? 'Bölüm', show: x.collectionName ?? 'Podcast', cover: x.artworkUrl600 ?? x.artworkUrl160,
  about: (x.description ?? x.shortDescription ?? '').slice(0, 2000), minutes: x.trackTimeMillis ? Math.max(1, Math.round(x.trackTimeMillis / 60000)) : undefined,
});

/** url: podcastUrl'den geçmiş bağlantı. */
export async function findEpisode(url: string): Promise<PodcastEpisode> {
  const apple = url.match(/^https:\/\/podcasts\.apple\.com\/.*\/id(\d+)\?i=(\d+)$/);
  let hit: Hit | undefined;
  if (apple) {
    hit = (await itunes(`lookup?id=${apple[1]}&entity=podcastEpisode&limit=300&country=tr`)).find((x) => String(x.trackId) === apple[2] && x.episodeUrl);
    if (!hit) throw new AiError('Bu bölüm Apple’ın herkese açık listesinde yok; çok eski ya da yalnızca abonelere açık olabilir.', 422);
  } else {
    const r = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(10000) }).catch(() => null);
    const title = r?.ok ? ((await r.json()) as { title?: string }).title?.trim() : '';
    if (!title) throw new AiError('Spotify bölümü okunamadı.', 422);
    hit = (await itunes(`search?${new URLSearchParams({ term: title, entity: 'podcastEpisode', country: 'tr', limit: '15' })}`)).find((x) => x.episodeUrl && plain(x.trackName) === plain(title));
    if (!hit) throw new AiError(`“${title}” Apple Podcasts’te bulunamadı. Yalnızca Spotify’da olan podcastler özetlenemiyor.`, 422);
  }
  const ep = toEpisode(hit);
  if ((ep.minutes ?? 0) > MAX_MINUTES) throw new AiError(`Bu bölüm ${ep.minutes} dakika; en fazla ${MAX_MINUTES} dakikalık bölümler özetlenebiliyor.`, 413);
  return ep;
}

/** Ses dosyaları ölçüm adreslerinden geçerek açılır; hiçbir adımda iç ağa gidilmez. */
export function safeUrl(u: string): URL | null {
  try {
    const x = new URL(u);
    return /^https?:$/.test(x.protocol) && !x.port && /\.[a-z]{2,}$/i.test(x.hostname) && !/\.(local|internal|localhost)$/i.test(x.hostname) ? x : null;
  } catch { return null; }
}

export async function episodeAudio(key: string, ep: PodcastEpisode): Promise<MediaPart> {
  const fail = new AiError('Bölümün ses dosyası alınamadı. Biraz sonra yeniden dene.');
  const signal = AbortSignal.timeout(80000);
  let at = safeUrl(ep.audio), r: Response | null = null;
  for (let i = 0; i < 10 && at; i++) {
    r = await fetch(at, { redirect: 'manual', signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; podcast)' } }).catch(() => null);
    const next = r && r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
    if (!next) break;
    at = safeUrl(new URL(next, at).href); r = null;
  }
  if (!r?.ok || !r.body) throw fail;
  const big = new AiError('Bölümün ses dosyası çok büyük.', 413);
  if (Number(r.headers.get('content-length') ?? 0) > MAX_BYTES) throw big;
  const parts: Uint8Array[] = [];
  let size = 0;
  try { for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) { size += c.length; if (size > MAX_BYTES) throw big; parts.push(c); } } catch (e) { throw e === big ? e : fail; }
  const mime = (r.headers.get('content-type') ?? '').split(';')[0];
  const data = new Uint8Array(size);
  let n = 0;
  for (const c of parts) { data.set(c, n); n += c.length; }
  return uploadMedia(key, data, /^audio\/(?!mpeg3|x-)/.test(mime) ? mime : /m4a|mp4/.test(mime + at!.pathname) ? 'audio/mp4' : 'audio/mpeg');
}
