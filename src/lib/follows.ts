import { db } from '../db/db';
import type { Post } from '../db/types';
import { cleanUrl } from './post';
import { savePost, startScan } from './posts';
import { callFollows } from './server';
import { getSyncState } from './sync';

/* Takip edilen kanallar ve yeni bölümleri. Asıl liste Kaydet'te durur; iki uygulama aynı listeyi görür. Burada yalnızca son hali saklanır. */

export interface Channel { id: string; title: string; platform: 'youtube' | 'podcast'; thumb?: string; url?: string }
export interface Episode { id: string; channel: string; title: string; url: string; thumb?: string; at?: string; minutes?: number; fresh: boolean }
export interface Follows { at: number; channels: Channel[]; episodes: Episode[] }
export interface PodcastHit { id: string; title: string; author?: string; thumb?: string }

const KEY = 'takip';
export const getFollows = async () => (await db.local.get(KEY))?.value as Follows | undefined;

const str = (v: unknown, max = 400) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const web = (v: unknown) => { const u = str(v, 2000); return u && /^https:\/\//.test(u) ? u : undefined; };
const rows = (v: unknown) => (Array.isArray(v) ? v : []).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object');

/** Kaydet'in satırlarını okur; tanınmayan alanlar atlanır. */
export function toFollows(r: { channels?: unknown; videos?: unknown }): Follows {
  const channels = rows(r.channels).flatMap((c): Channel[] => {
    const id = str(c.id), title = str(c.title);
    return id && title ? [{ id, title, platform: c.platform === 'podcast' ? 'podcast' : 'youtube', thumb: web(c.thumbnail), url: web(c.url) }] : [];
  });
  const known = new Map(channels.map((c) => [c.id, c]));
  const episodes = rows(r.videos).flatMap((v): Episode[] => {
    const id = str(v.id), title = str(v.title), ch = known.get(String(v.channel_ref));
    const url = web(v.url) ?? (ch?.platform === 'youtube' && /^[\w-]{11}$/.test(String(v.video_id)) ? `https://www.youtube.com/watch?v=${v.video_id}` : undefined);
    if (!id || !title || !ch || !url) return [];
    return [{ id, channel: ch.id, title, url, thumb: web(v.thumbnail), at: str(v.published_at), minutes: Number(v.duration_min) || undefined, fresh: v.status === 'yeni' }];
  }).sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
  return { at: Date.now(), channels, episodes };
}

async function request(body: object) {
  const r = await callFollows<{ channels?: unknown; videos?: unknown }>(body);
  await db.local.put({ key: KEY, value: toFollows(r) });
}
let tried = 0, failed = false;
/** Kaydet'teki son listeyi alır. Orada yapılan takip hemen görünsün diye yalnızca art arda sorma engellenir; kanalların yeni bölümlerine Kaydet işlevi zaten saatte bir bakar. */
export async function refreshFollows(force = false) {
  if (getSyncState().status === 'off') return;
  if (!force && Date.now() - tried < (failed ? 120_000 : 15_000)) return;
  tried = Date.now();
  try { await request({ action: 'takip', force }); failed = false; } catch (e) { failed = true; throw e; }
}
export const follow = (url: string) => request({ action: 'takipEkle', url });
export const unfollow = (id: string) => request({ action: 'takipCik', id });
export const hideEpisode = (id: string) => request({ action: 'takipGizle', id });
export const searchPodcasts = async (q: string): Promise<PodcastHit[]> => rows((await callFollows<{ results?: unknown }>({ action: 'takipAra', q })).results)
  .flatMap((x) => { const id = str(x.id), title = str(x.title); return id && title ? [{ id, title, author: str(x.author), thumb: web(x.thumbnail) }] : []; });

/** Henüz özetlenmemiş yeni bölümler. */
export function freshEpisodes(f: Follows | undefined, posts: Post[] | undefined): Episode[] {
  if (!f || !posts) return [];
  const have = new Set(posts.flatMap((p) => (p.url ? [episodeKey(p.url)] : [])));
  return f.episodes.filter((e) => e.fresh && !have.has(episodeKey(e.url)));
}
/** Apple'ın bağlantısında bölümü "i" belirler; adın yazılışı değişebilir. */
export const episodeKey = (url: string) => { const i = url.match(/podcasts\.apple\.com\/.*[?&]i=(\d+)/)?.[1]; return i ? `apple:${i}` : cleanUrl(url) ?? url; };

/** Bölümü özetletir; sonuç kendi sayfasında birikir ve Kaydet'e de gider. */
export async function summarize(e: Episode, channel?: Channel): Promise<string> {
  const p = await savePost(e.url, { title: e.title, thumb: e.thumb, channel: channel?.title, minutes: e.minutes });
  if (!p.items) void startScan(p);
  return p.id;
}
