import { db, flushTombstones, newId, now } from '../db/db';
import type { Post, PostItem, PostSource } from '../db/types';
import { cleanUrl, expandPost, fromPostAI, isInstagram, parsePost, readImage, UNREADABLE, urlOf, youtubeOf, type PostResult } from './post';
import { fetchJob, fetchSaved, forgetJob, Offline, readPost, sendSaved, startVideo, type JobAnswer } from './server';
import { getSyncState } from './sync';
import { normalize } from './text';

/* Kaydedilen gönderiler (eşitlenir) ve incelemenin durumu (yalnızca incelemeyi başlatan cihazda). */

export const SOURCES: Record<PostSource, string> = { youtube: 'YouTube', instagram: 'Instagram', podcast: 'Podcast', other: 'Gönderi' };
export const postTitle = (p: Post) => p.title ?? (p.source === 'youtube' ? 'YouTube videosu' : p.source === 'instagram' ? 'Instagram gönderisi' : p.source === 'podcast' ? 'Podcast bölümü' : p.text?.split('\n')[0].slice(0, 80) || 'Gönderi');

export function sourceOf(url = ''): PostSource {
  if (youtubeOf(url)) return 'youtube';
  if (isInstagram(url)) return 'instagram';
  return /^https?:\/\/podcasts\.apple\.com\//.test(url) ? 'podcast' : 'other';
}
const youtubeThumb = (url?: string) => { const id = url && youtubeOf(url)?.slice(-11); return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : undefined; };

/** Gönderiyi kaydeder; aynı bağlantı daha önce kaydedildiyse onu döndürür. */
export async function savePost(input: string): Promise<Post> {
  const url = cleanUrl(input), raw = urlOf(input);
  const text = (raw ? input.replace(raw, '') : input).trim() || undefined;
  const old = url && (await db.posts.filter((p) => !!p.url && cleanUrl(p.url) === url).first());
  if (old) return old;
  const post: Post = { id: newId(), source: sourceOf(url), url, text, thumb: youtubeThumb(url), createdAt: now(), updatedAt: now() };
  await db.posts.add(post);
  if (post.source === 'youtube') void readPost(url!).then((r) => db.posts.update(post.id, { title: r.text.slice(0, 160), updatedAt: now() })).catch(() => {});
  return post;
}

export async function deletePost(id: string) { await db.posts.delete(id); await db.local.delete(KEY + id); }
export async function removeItem(p: Post, item: PostItem) {
  await db.posts.update(p.id, { items: p.items?.filter((x) => !sameWork(x, item)), updatedAt: now() });
}

/* ---------- İnceleme ---------- */
export interface Scan { at: number; job?: string; error?: string }
const KEY = 'scan:';
const GIVE_UP = 300_000;
const CUT = 'İnceleme yarıda kaldı. Yeniden dene.';

export const getScan = async (id: string) => (await db.local.get(KEY + id))?.value as Scan | undefined;
/** Gönderi kimliğine göre süren ya da hata veren incelemeler. */
export const getScans = async () => new Map((await db.local.where('key').startsWith(KEY).toArray()).map((x) => [x.key.slice(KEY.length), x.value as Scan]));
const put = (id: string, value: Scan) => db.local.put({ key: KEY + id, value });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Bu oturumda ilerleyen incelemeler */
const active = new Set<string>();

/** Video ve Instagram sunucuda incelenir, sayfa kapansa da sürer. Ekran görüntüsü ve metin doğrudan sorulur. */
export async function startScan(p: Post, shots: File[] = []): Promise<void> {
  if (active.has(p.id)) return;
  const job = !shots.length && (p.source === 'youtube' || p.source === 'instagram') ? newId() : undefined;
  const scan: Scan = { at: Date.now(), job };
  active.add(p.id);
  try {
    await put(p.id, scan);
    if (job) {
      try { await startVideo(job, p.url!); } catch (e) {
        // Yanıt yolda kaybolduysa iş sunucuda sürüyor olabilir
        if (!(e instanceof Offline)) return await finish(p.id, scan, { error: (e as Error).message });
      }
      return await poll(p.id, scan);
    }
    try {
      const body = await expandPost([p.url, p.text].filter(Boolean).join('\n'), shots.length > 0);
      const [r, thumb] = await Promise.all([fromPostAI(body, shots), shots[0] && !p.thumb ? small(shots[0]) : undefined]);
      await finish(p.id, scan, { result: r, thumb });
    } catch (e) { await finish(p.id, scan, { error: (e as Error).message }); }
  } finally { active.delete(p.id); }
}

const small = async (b: Blob) => { try { const t = await readImage(b, 320); return `data:${t.mime};base64,${t.data}`; } catch { return undefined; } };
async function coverOf(c: JobAnswer['cover']) {
  if (!c) return undefined;
  return small(new Blob([Uint8Array.from(atob(c.data), (x) => x.charCodeAt(0))], { type: c.mime }));
}

/** İnceleme hâlâ geçerliyse sonucu yazar; kullanıcı bu arada vazgeçmiş ya da gönderiyi silmiş olabilir. */
async function finish(id: string, scan: Scan, o: { result?: PostResult; thumb?: string; error?: string }) {
  const cur = await getScan(id);
  if (!cur || cur.at !== scan.at || cur.error) return;
  const post = await db.posts.get(id);
  if (!post || o.result) await db.local.delete(KEY + id); else await put(id, { at: scan.at, error: o.error });
  if (post && o.result) {
    const { title, summary, items } = o.result;
    await db.posts.update(id, { title: post.title ?? title, summary, items, thumb: post.thumb ?? o.thumb, scannedAt: now(), updatedAt: now() });
  }
  if (scan.job) void forgetJob(scan.job);
}
export const cancelScan = (id: string) => db.local.delete(KEY + id);

async function poll(id: string, scan: Scan, every = 3000): Promise<void> {
  for (;;) {
    const cur = await getScan(id);
    if (!cur || cur.at !== scan.at || cur.error) return;
    const late = Date.now() - scan.at > GIVE_UP;
    try {
      const r = await fetchJob(scan.job!);
      if (!r.waiting) {
        const result = r.answer ? parsePost(r.answer) : null;
        return await finish(id, scan, result ? { result, thumb: await coverOf(r.cover) } : { error: r.error ?? UNREADABLE });
      }
      if (late) return await finish(id, scan, { error: 'Gönderi incelenemedi. Yeniden dene.' });
    } catch (e) {
      if (!(e instanceof Offline)) return await finish(id, scan, { error: (e as Error).message });
    }
    await wait(late ? 15000 : every);
  }
}

/** Uygulama yeniden açılınca yarım kalan incelemeleri sürdürür. */
export async function resumeScans() {
  await migrateScan();
  for (const [id, scan] of await getScans()) {
    if (scan.error || active.has(id)) continue;
    if (!scan.job) { await put(id, { at: scan.at, error: CUT }); continue; }
    active.add(id);
    void poll(id, scan).finally(() => active.delete(id));
  }
}

/** Önceki sürüm tek bir incelemeyi yalnızca cihazda tutuyordu. */
async function migrateScan() {
  const old = (await db.local.get('postScan'))?.value as { status: 'running' | 'done' | 'error'; text: string; job?: string; at: number; result?: PostResult; error?: string } | undefined;
  if (!old) return;
  await db.local.delete('postScan');
  const p = await savePost(old.text);
  if (old.result && !p.items) await db.posts.update(p.id, { title: p.title ?? old.result.title, summary: old.result.summary, items: old.result.items });
  else if (old.status !== 'done') await put(p.id, { at: old.at, job: old.job, error: old.status === 'error' ? old.error ?? UNREADABLE : undefined });
}

/* ---------- Bütün gönderilerdeki yapımlar ---------- */
export interface Work { s: PostItem; posts: Post[] }
const plain = (t?: string) => normalize(t).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function sameWork(a: PostItem, b: PostItem): boolean {
  if (a.type !== b.type) return false;
  if (a.tmdbId && b.tmdbId) return a.tmdbId === b.tmdbId;
  const names = [a.title, a.local].filter(Boolean).map(plain);
  if (![b.title, b.local].some((t) => t && names.includes(plain(t)))) return false;
  // Kitabın yılı baskıya göre değişir; yazarı karşılaştır
  if (a.type === 'book') { const w = plain(a.creator).split(' '); return !a.creator || !b.creator || plain(b.creator).split(' ').some((x) => x.length > 2 && w.includes(x)); }
  return !a.year || !b.year || Math.abs(a.year - b.year) <= 1;
}

/** Aynı yapımı birleştirir; en çok gönderide geçen üstte, eşitse en yeni gönderi önde. */
export function collectWorks(posts: Post[]): Work[] {
  const out: Work[] = [];
  const byName = new Map<string, Work[]>();
  for (const p of [...posts].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    for (const s of p.items ?? []) {
      const keys = [...new Set([s.title, s.local].filter(Boolean).map((t) => `${s.type}:${plain(t)}`))];
      let w = keys.flatMap((k) => byName.get(k) ?? []).find((x) => sameWork(x.s, s));
      if (!w) { w = { s: { ...s }, posts: [] }; out.push(w); }
      else for (const k of ['local', 'creator', 'year', 'why', 'tmdbId', 'poster'] as const) if (w.s[k] === undefined) Object.assign(w.s, { [k]: s[k] });
      if (!w.posts.includes(p)) w.posts.push(p);
      for (const k of keys) { const l = byName.get(k) ?? []; if (!l.includes(w)) byName.set(k, [...l, w]); }
    }
  }
  return out.sort((a, b) => b.posts.length - a.posts.length);
}

/* ---------- Kaydet'te birikenler ---------- */
const str = (v: unknown, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const web = (v: unknown) => { const u = str(v, 2000); return u && /^https:\/\//.test(u) ? u : undefined; };
const MEDIUM: Record<string, PostItem['type']> = { film: 'film', dizi: 'series', kitap: 'book' };

/** Kaydet'in kayıtlarını gönderiye çevirir; tanınmayan alanlar atlanır. */
export function fromSaved(rows: unknown[]): Post[] {
  return rows.flatMap((x): Post[] => {
    const r = (x ?? {}) as Record<string, unknown>;
    const id = str(r.id), at = str(r.created_at);
    const works = (Array.isArray(r.works) ? r.works : []) as Record<string, unknown>[];
    const items = [...works].sort((a, b) => Number(a.rank ?? 0) - Number(b.rank ?? 0)).flatMap((w): PostItem[] => {
      const type = MEDIUM[String(w.medium)], title = str(w.title);
      if (!type || !title) return [];
      const year = Number(String(w.year ?? '').match(/^\d{4}/)?.[0]);
      const tmdb = type !== 'book' && String(w.ext_id ?? '').match(type === 'film' ? /^tmdb:movie:(\d+)$/ : /^tmdb:tv:(\d+)$/)?.[1];
      return [{ type, title, creator: str(w.creator), year: year || undefined, why: str(w.note), tmdbId: tmdb ? Number(tmdb) : undefined, poster: web(w.poster) }];
    });
    const url = web(r.source_url);
    // Yapım geçmeyen kayıtlardan yalnızca özeti olan podcast ve videolar alınır
    const talk = ['youtube', 'podcast'].includes(sourceOf(url)) && !!str(r.summary);
    if (!id || !at || !(items.length || talk)) return [];
    const iso = new Date(at).toISOString();
    return [{ id: `kaydet:${id}`, source: sourceOf(url), url, title: str(r.title, 160) ?? (url ? undefined : 'Kaydet’e elle eklediklerin'), thumb: web(r.thumbnail) ?? youtubeThumb(url), summary: str(r.summary, 3000), items, createdAt: iso, updatedAt: iso }];
  });
}

const content = (p: Post) => JSON.stringify([p.title, p.summary, p.thumb, p.url, p.items]);
const origin = (p: Post) => p.id.slice('kaydet:'.length);
let tried = 0;
/** Kaydet'teki yeni gönderileri ekler. Burada silinen ya da daha önce alınan gönderi yeniden gelmez. */
export async function importSaved() {
  if (getSyncState().status !== 'ok' || Date.now() - tried < 2 * 60_000) return;
  tried = Date.now();
  const last = (await db.local.get('kaydet'))?.value as { at: number; seen: string[] } | undefined;
  const all = fromSaved((await fetchSaved()).posts);
  await flushTombstones();
  const seen = new Set(last?.seen);
  const [have, gone] = await Promise.all([db.posts.toArray(), Promise.all(all.map(async (p) => (await db.tombstones.bulkGet([`posts:${p.id}`, `posts:${origin(p)}`])).some(Boolean)))]);
  const urls = new Set(have.filter((p) => p.url && p.items).map((p) => cleanUrl(p.url!)));
  const mine = new Map(have.map((p) => [p.id, p]));
  const fresh = all.filter((p, i) => {
    const old = mine.get(p.id);
    // Kaydet yapımları ve kapakları sonradan tamamlar; burada değiştirilmemiş gönderi güncellenir
    if (old) return old.updatedAt === old.createdAt && content(old) !== content(p);
    // Buradan gönderilmiş olan geri alınmaz
    return !seen.has(p.id) && !mine.has(origin(p)) && !gone[i] && !(p.url && urls.has(cleanUrl(p.url)));
  });
  if (fresh.length) await db.posts.bulkPut(fresh);
  await db.local.put({ key: 'kaydet', value: { at: Date.now(), seen: all.map((p) => p.id) } });
}

/** Burada incelenen ve Kaydet'e henüz gitmemiş gönderiler. Kaydet'ten gelenler geri gönderilmez. */
export const unsent = (posts: Post[]) => posts.filter((p) => !p.id.startsWith('kaydet:') && !!p.url && !!p.items
  && (p.items.length > 0 || (!!p.summary && p.source === 'youtube')) && (!p.sentAt || (p.scannedAt ?? '') > p.sentAt));

let failed = 0;
async function sendPosts() {
  if (getSyncState().status !== 'ok' || Date.now() - failed < 2 * 60_000) return;
  const list = unsent(await db.posts.toArray()).slice(0, 10);
  if (!list.length) return;
  const at = now();
  try {
    await sendSaved(list.map((p) => ({ id: p.id, url: p.url, title: postTitle(p), summary: p.summary, thumb: p.thumb, source: p.source, createdAt: p.createdAt, items: p.items, again: !!p.sentAt })));
  } catch (e) { failed = Date.now(); throw e; }
  for (const p of list) await db.posts.update(p.id, { sentAt: at });
}

let busy = false;
/** Kaydet ile iki yönlü eşitleme: önce buradakiler gider, sonra oradakiler gelir. */
export async function syncSaved() {
  if (busy) return;
  busy = true;
  try { await sendPosts().catch(() => {}); await importSaved(); } catch { /* sonraki açılışta yeniden denenir */ } finally { busy = false; }
}
