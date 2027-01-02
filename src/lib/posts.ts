import { db, flushTombstones, newId, now } from '../db/db';
import type { Post, PostItem, PostSource } from '../db/types';
import { cleanUrl, expandPost, isInstagram, isPodcast, parsePost, postQuestion, readImage, UNREADABLE, urlOf, youtubeOf, type PostResult } from './post';
import { fetchJob, fetchSaved, forgetJob, Offline, readPost, sendSaved, startAsk, startVideo, type JobAnswer } from './server';
import { getSyncState } from './sync';
import { toDetail, toMinutes } from './talks';
import { normalize } from './text';

/* Kaydedilen gönderiler (eşitlenir) ve incelemenin durumu (yalnızca incelemeyi başlatan cihazda). */

export const SOURCES: Record<PostSource, string> = { youtube: 'YouTube', instagram: 'Instagram', podcast: 'Podcast', other: 'Gönderi' };
export const postTitle = (p: Post) => p.title ?? (p.source === 'youtube' ? 'YouTube videosu' : p.source === 'instagram' ? 'Instagram gönderisi' : p.source === 'podcast' ? 'Podcast bölümü' : p.text?.split('\n')[0].slice(0, 80) || 'Gönderi');

export function sourceOf(url = ''): PostSource {
  if (youtubeOf(url)) return 'youtube';
  if (isInstagram(url)) return 'instagram';
  return isPodcast(url) || /^https:\/\/podcasts\.apple\.com\//.test(url) ? 'podcast' : 'other';
}
const youtubeThumb = (url?: string) => { const id = url && youtubeOf(url)?.slice(-11); return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : undefined; };

/** Gönderiyi kaydeder; aynı bağlantı daha önce kaydedildiyse onu döndürür. */
export async function savePost(input: string, known: Pick<Post, 'title' | 'thumb' | 'channel' | 'minutes'> = {}): Promise<Post> {
  const url = cleanUrl(input), raw = urlOf(input);
  const text = (raw ? input.replace(raw, '') : input).trim() || undefined;
  const old = url && (await db.posts.filter((p) => !!p.url && cleanUrl(p.url) === url).first());
  if (old && old.aside) {
    // Kaydet'te başka bir kategoride durduğu için gizliydi; burada elle eklenince görünür kalır
    const shown = { aside: undefined, scannedAt: old.scannedAt ?? now(), updatedAt: now() };
    await db.posts.update(old.id, shown);
    return { ...old, ...shown };
  }
  if (old) return old;
  const post: Post = { id: newId(), source: sourceOf(url), url, text, ...known, thumb: known.thumb ?? youtubeThumb(url), createdAt: now(), updatedAt: now() };
  await db.posts.add(post);
  if (post.source === 'youtube' && !post.title) void readPost(url!).then((r) => db.posts.update(post.id, { title: r.text.slice(0, 160), updatedAt: now() })).catch(() => {});
  return post;
}

export async function deletePost(id: string) { await db.posts.delete(id); await db.local.delete(KEY + id); }
export async function removeItem(p: Post, item: PostItem) {
  const drop = p.items?.filter((x) => sameWork(x, item)) ?? [];
  await db.posts.update(p.id, { items: p.items?.filter((x) => !drop.includes(x)), ...(fromKaydet(p) && { removed: [...(p.removed ?? []), ...drop] }), updatedAt: now() });
}

/* ---------- İnceleme ---------- */
/** sending: metin ya da görüntüler sunucuya ulaşana kadar uygulama açık kalmalı */
export interface Scan { at: number; job?: string; sending?: boolean; error?: string }
const KEY = 'scan:';
const GIVE_UP = 330_000;
const CUT = 'İnceleme yarıda kaldı. Yeniden dene.';

export const getScan = async (id: string) => (await db.local.get(KEY + id))?.value as Scan | undefined;
/** Gönderi kimliğine göre süren ya da hata veren incelemeler. */
export const getScans = async () => new Map((await db.local.where('key').startsWith(KEY).toArray()).map((x) => [x.key.slice(KEY.length), x.value as Scan]));
const put = (id: string, value: Scan) => db.local.put({ key: KEY + id, value });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Bu oturumda ilerleyen incelemeler */
const active = new Set<string>();

/** İnceleme sunucuda yapılır, uygulama kapansa da sürer. Video ve Instagram yalnızca bağlantıyla, ötekiler metin ve görüntülerle gider. */
export async function startScan(p: Post, shots: File[] = []): Promise<void> {
  if (active.has(p.id)) return;
  const byLink = !shots.length && (p.source === 'youtube' || p.source === 'instagram' || p.source === 'podcast');
  const scan: Scan = { at: Date.now(), job: newId(), sending: !byLink || undefined };
  active.add(p.id);
  try {
    await put(p.id, scan);
    try {
      if (byLink) await startVideo(scan.job!, p.url!);
      else {
        const [q, thumb] = await Promise.all([
          expandPost([p.url, p.text].filter(Boolean).join('\n'), shots.length > 0).then((t) => postQuestion(t, shots)), shots[0] && !p.thumb ? small(shots[0]) : undefined,
        ]);
        // Uygulama kapanırsa görüntüler kaybolur; kapak baştan yazılır
        if (thumb) await db.posts.update(p.id, { thumb });
        await startAsk(scan.job!, q.prompt, q.images);
      }
    } catch (e) {
      // Yanıt yolda kaybolduysa iş sunucuda sürüyor olabilir
      if (!(e instanceof Offline) || (!byLink && globalThis.navigator?.onLine === false)) return await finish(p.id, scan, { error: (e as Error).message });
    }
    if (scan.sending) await db.transaction('rw', db.local, async () => { if ((await getScan(p.id))?.at === scan.at) await put(p.id, { at: scan.at, job: scan.job }); });
    await poll(p.id, scan);
  } finally { active.delete(p.id); }
}

const small = async (b: Blob) => { try { const t = await readImage(b, 320); return `data:${t.mime};base64,${t.data}`; } catch { return undefined; } };
async function coverOf(c: JobAnswer['cover']) {
  if (!c) return undefined;
  return small(new Blob([Uint8Array.from(atob(c.data), (x) => x.charCodeAt(0))], { type: c.mime }));
}

/** İnceleme hâlâ geçerliyse sonucu yazar; kullanıcı bu arada vazgeçmiş ya da gönderiyi silmiş olabilir. */
async function finish(id: string, scan: Scan, o: { result?: PostResult; thumb?: string; channel?: string; minutes?: number; error?: string }) {
  const cur = await getScan(id);
  if (!cur || cur.at !== scan.at || cur.error) return;
  const post = await db.posts.get(id);
  if (!post || o.result) await db.local.delete(KEY + id); else await put(id, { at: scan.at, error: o.error });
  if (post && o.result) {
    const { title, summary, items, detail, topic } = o.result;
    await db.posts.update(id, { title: post.title ?? title, summary, items, detail, topic: topic ?? post.topic, channel: post.channel ?? o.channel, minutes: post.minutes ?? o.minutes, thumb: post.thumb ?? o.thumb, scannedAt: now(), updatedAt: now() });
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
        return await finish(id, scan, result ? { result, thumb: r.coverUrl ?? await coverOf(r.cover), channel: r.channel, minutes: r.minutes } : { error: r.error ?? UNREADABLE });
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
    if (scan.sending) await put(id, { at: scan.at, job: scan.job });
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

/** Kaydet'te bu türdeki videolar bilgi değil; içinde yapım geçmiyorsa gösterilmez */
const ASIDE = ['tarif', 'spor', 'mekan', 'urun'];
/** Cultura'yı ilgilendiren Kaydet kategorileri. Ötekiler (oyun, tarif, mekân, yazılım…) ve sonradan açılanlar yalnızca Kaydet'te kalır. */
const TYPES = ['film', 'kitap', 'youtube'], NAMES = ['egitim', 'tarih', 'mimari', 'sanat', 'bilim', 'felsefe', 'edebiyat', 'kultur'];
function outside(category: unknown): boolean {
  const c = category as { type?: unknown; name?: unknown } | null | undefined;
  return !!c && !TYPES.includes(String(c.type)) && !NAMES.includes(normalize(String(c.name ?? '')));
}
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
    const video = ['youtube', 'podcast'].includes(sourceOf(url)), talk = video && !!str(r.summary);
    if (!id || !at || !(items.length || talk)) return [];
    const iso = new Date(at).toISOString();
    return [{ id: `kaydet:${id}`, source: sourceOf(url), url, title: str(r.title, 160) ?? (url ? undefined : 'Kaydet’e elle eklediklerin'), thumb: web(r.thumbnail) ?? youtubeThumb(url), summary: str(r.summary, 3000), items,
      ...(video && { detail: toDetail({ points: r.steps, tips: r.tips, facts: r.facts, chapters: r.chapters, view: r.viewpoint }), channel: str(r.author), topic: str(r.subcategory, 60), minutes: toMinutes(r.duration) }), aside: outside(r.category) || (video && !items.length && ASIDE.includes(String(r.kind))) || undefined, createdAt: iso, updatedAt: iso }];
  });
}

const content = (p: Post) => JSON.stringify([p.title, p.summary, p.thumb, p.url, p.items, p.detail, p.channel, p.topic, p.minutes, p.aside]);
const fromKaydet = (p: Pick<Post, 'id'>) => p.id.startsWith('kaydet:');
const origin = (p: Post) => p.id.slice('kaydet:'.length);
/** Kaydet'e elle eklenenlerin toplandığı gönderi */
const LOOSE = 'kaydet:elle';
const without = (items: PostItem[] = [], out: PostItem[] = []) => items.filter((i) => !out.some((r) => sameWork(r, i)));
/** Kaydet'te verilen andan önce eklenmiş yapımlar */
function addedBefore(rows: unknown[], id: string, at: number): PostItem[] {
  const r = rows.find((x) => `kaydet:${(x as { id?: string } | null)?.id}` === id) as { works?: { created_at?: string }[] } | undefined;
  return r ? fromSaved([{ ...r, works: (r.works ?? []).filter((w) => !(Date.parse(w.created_at ?? '') > at)) }])[0]?.items ?? [] : [];
}
let tried = 0;
/** Kaydet'teki yeni gönderileri ekler. Burada silinen ya da daha önce alınan gönderi yeniden gelmez. */
export async function importSaved(): Promise<boolean> {
  if (getSyncState().status !== 'ok' || Date.now() - tried < 2 * 60_000) return false;
  tried = Date.now();
  const last = (await db.local.get('kaydet'))?.value as { at: number; seen: string[] } | undefined;
  const rows = (await fetchSaved()).posts;
  const all = fromSaved(rows);
  await flushTombstones();
  const seen = new Set(last?.seen);
  const [have, scans, gone] = await Promise.all([db.posts.toArray(), getScans(), Promise.all(all.map(async (p) => (await db.tombstones.bulkGet([`posts:${p.id}`, `posts:${origin(p)}`])).some(Boolean)))]);
  const mine = new Map(have.map((p) => [p.id, p]));
  const own = new Map(have.filter((p) => p.url && !fromKaydet(p)).map((p) => [cleanUrl(p.url!), p]));
  const busyScan = (id: string) => { const s = scans.get(id); return !!s && !s.error; };
  const fresh: Post[] = [], double: string[] = [];
  for (const [i, p] of all.entries()) {
    const old = mine.get(p.id), same = p.url ? own.get(cleanUrl(p.url)) : undefined;
    if (old) {
      // Burada incelenmeden duran aynı bağlantı ikinci kart olmasın
      if (same && !same.items && !same.text && !busyScan(same.id)) double.push(same.id);
      // Kaydet yapımları ve kapakları sonradan tamamlar. Burada yeniden incelenen gönderiye dokunulmaz, listeden çıkarılanlar geri gelmez
      if (old.scannedAt) continue;
      const removed = old.removed ?? (old.updatedAt === old.createdAt ? undefined : without(addedBefore(rows, p.id, Date.parse(old.updatedAt) || Infinity), old.items));
      const next = removed ? { ...p, items: without(p.items, removed), removed, updatedAt: old.updatedAt } : p;
      if (content(old) !== content(next)) fresh.push(next);
      continue;
    }
    if (gone[i] && p.id === LOOSE) {
      // Silinen liste, yalnızca silindikten sonra eklenenlerle yeniden başlar
      const t = await db.tombstones.get(`posts:${LOOSE}`);
      const removed = addedBefore(rows, p.id, t?.at ?? Infinity), items = without(p.items, removed);
      if (items.length) fresh.push({ ...p, items, removed, updatedAt: now() });
      continue;
    }
    // Buradan gönderilmiş olan geri alınmaz
    if (seen.has(p.id) || mine.has(origin(p)) || gone[i]) continue;
    if (!same) { fresh.push(p); continue; }
    // Bağlantısı burada incelenmeden duruyorsa Kaydet'teki sonucu o kart alır
    if (!same.items && !busyScan(same.id)) {
      fresh.push({ ...same, title: same.title ?? p.title, summary: p.summary, thumb: same.thumb ?? p.thumb, items: p.items, detail: p.detail, channel: p.channel, topic: p.topic, minutes: p.minutes, scannedAt: now(), sentAt: now(), updatedAt: now() });
      await db.local.delete(KEY + same.id);
    }
  }
  if (fresh.length) await db.posts.bulkPut(fresh);
  for (const id of double) await deletePost(id);
  await db.local.put({ key: 'kaydet', value: { at: Date.now(), seen: all.map((p) => p.id) } });
  return true;
}

/** Burada incelenen ve Kaydet'e henüz gitmemiş gönderiler. Kaydet'ten gelenler geri gönderilmez. */
export const unsent = (posts: Post[]) => posts.filter((p) => !fromKaydet(p) && !!p.url && !!p.items
  && (p.items.length > 0 || (!!p.summary && (p.source === 'youtube' || p.source === 'podcast'))) && (!p.sentAt || (p.scannedAt ?? '') > p.sentAt));

let failed = 0;
async function sendPosts() {
  if (getSyncState().status !== 'ok' || Date.now() - failed < 2 * 60_000) return;
  failed = 0;
  const list = unsent(await db.posts.toArray()).slice(0, 10);
  if (!list.length) return;
  const at = now();
  try {
    await sendSaved(list.map((p) => ({ id: p.id, url: p.url, title: postTitle(p), summary: p.summary, thumb: p.thumb, source: p.source, createdAt: p.createdAt, items: p.items, detail: p.detail, channel: p.channel, topic: p.topic, minutes: p.minutes, again: !!p.sentAt })));
  } catch (e) { failed = Date.now(); throw e; }
  for (const p of list) await db.posts.update(p.id, { sentAt: at });
}

/** Kaydet bağlantısının bu cihazdaki durumu. Tek seferlik aksama uyarı sayılmaz. */
export interface SavedState { at?: number; fails: number; error?: string }
const STATE = 'kaydetDurum';
export const getSavedState = async () => (await db.local.get(STATE))?.value as SavedState | undefined;
export const savedBroken = (s?: SavedState) => (s?.fails ?? 0) >= 3;

let busy = false;
/** Kaydet ile iki yönlü eşitleme: önce buradakiler gider, sonra oradakiler gelir. force: elle yeniden deneme. */
export async function syncSaved(force = false) {
  if (busy) return;
  busy = true;
  if (force) tried = failed = 0;
  let error: Error | undefined, ran = false;
  try {
    await sendPosts().catch((e: Error) => { error = e; });
    await importSaved().then((r) => { ran = r; }, (e: Error) => { error = e; });
    const old = await getSavedState();
    // İnternetin olmaması Kaydet'in sorunu değil
    if (error) { if (!(error instanceof Offline)) await db.local.put({ key: STATE, value: { at: old?.at, fails: (old?.fails ?? 0) + 1, error: error.message } }); }
    else if (ran && !failed) await db.local.put({ key: STATE, value: { at: Date.now(), fails: 0 } });
  } finally { busy = false; }
}
