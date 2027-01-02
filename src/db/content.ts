import { db, newId, now } from './db';
import { today } from '../lib/text';
import type { Airing, BookEdition, Content, Episode, Quote, Status, WatchEvent } from './types';

export type ContentInput = Omit<Content, 'id' | 'createdAt' | 'updatedAt'>;

export const clampProgress = (n: number) => Math.max(0, Math.min(100, Math.round(Number.isFinite(n) ? n : 0)));
export const clampRating = (n: number | undefined) =>
  n === undefined || n === null || Number.isNaN(n) ? undefined : Math.max(1, Math.min(10, Math.round(n)));

/** İş kuralı: tamamlandı → %100. Durum ve ilerleme aksi halde bağımsızdır. */
export function applyRules<T extends Partial<Content>>(c: T): T {
  const out = { ...c };
  if (out.progress !== undefined) out.progress = clampProgress(out.progress);
  if ('rating' in out) out.rating = clampRating(out.rating);
  if (out.status === 'completed') out.progress = 100;
  if (out.title !== undefined) out.title = out.title.trim();
  return out;
}

export async function createContent(input: ContentInput): Promise<string> {
  const id = newId();
  const t = now();
  await db.contents.add(applyRules({ ...input, id, createdAt: t, updatedAt: t }) as Content);
  return id;
}

export async function updateContent(id: string, patch: Partial<Content>) {
  await db.contents.update(id, { ...applyRules(patch), updatedAt: now() });
}

/** Durum değişikliği. Tamamlanan içeriğe bugünün tarihi yazılır; kullanıcı değiştirebilir ya da silebilir. */
export async function setStatus(id: string, status: Status) {
  const c = await db.contents.get(id);
  if (!c) return;
  await updateContent(id, status === 'completed' ? { status, endDate: c.endDate ?? today() } : { status });
  if (status === 'completed' && c.type === 'series') await fillWatched(id);
}

export async function deleteContent(id: string) {
  await db.transaction('rw', [db.contents, db.editions, db.quotes, db.episodes, db.watchEvents, db.answers, db.collectionItems], async () => {
    await db.collectionItems.where('contentId').equals(id).delete();
    await db.answers.where('contentId').equals(id).delete();
    await db.editions.where('contentId').equals(id).delete();
    await db.quotes.where('contentId').equals(id).delete();
    await db.episodes.where('contentId').equals(id).delete();
    await db.watchEvents.where('contentId').equals(id).delete();
    await db.contents.delete(id);
  });
}

/* ---------- Kitap ---------- */

export async function saveEdition(e: Omit<BookEdition, 'id'> & { id?: string }) {
  const ed: BookEdition = { ...e, id: e.id ?? newId() };
  await db.editions.put(ed);
  await syncBookProgress(ed.contentId);
  return ed.id;
}

export async function deleteEdition(id: string) {
  const ed = await db.editions.get(id);
  await db.editions.delete(id);
  if (ed) await syncBookProgress(ed.contentId);
}

/** Sayfa bilgisi olan en ileri kopyadan kitabın yüzdesini hesaplar. */
export async function syncBookProgress(contentId: string) {
  const eds = await db.editions.where('contentId').equals(contentId).toArray();
  const pcts = eds
    .filter((e) => e.pagesTotal && e.pagesTotal > 0 && e.pagesRead !== undefined)
    .map((e) => clampProgress(((e.pagesRead ?? 0) / e.pagesTotal!) * 100));
  if (!pcts.length) return;
  const c = await db.contents.get(contentId);
  if (!c || c.status === 'completed') return;
  const progress = Math.max(...pcts);
  await updateContent(contentId, {
    progress,
    status: c.status === 'planned' && progress > 0 ? 'in_progress' : c.status,
  });
}

export async function addQuote(contentId: string, text: string, location?: string) {
  const q: Quote = { id: newId(), contentId, text: text.trim(), location, createdAt: now() };
  await db.quotes.add(q);
}

/* ---------- Dizi ---------- */

/** Her cihazda aynı çıkan kimlik: iki cihaz aynı yeni bölümü eklerse senkronda tek kayıt olur. */
const episodeKey = (contentId: string, season: number, n: number) => `${contentId}:${season}:${n}`;

export const isAired = (airing: Airing | undefined, e: Pick<Episode, 'season' | 'number'>) => {
  const l = airing?.lastAired;
  return !l || e.season < l.season || (e.season === l.season && e.number <= l.episode);
};

/** Yayını bitmiş dizi: yeni bölüm beklenmez. */
export const hasEnded = (airing?: Airing) => airing?.status === 'Ended' || airing?.status === 'Canceled';

async function seriesState(contentId: string) {
  const [c, eps, events] = await Promise.all([
    db.contents.get(contentId),
    db.episodes.where('contentId').equals(contentId).toArray(),
    db.watchEvents.where('contentId').equals(contentId).toArray(),
  ]);
  return { c, eps, events, watched: new Set(events.map((w) => w.episodeId)) };
}

/** "İzledim" denen dizide yayınlanmış bölümleri izlenmiş sayar.
 * Hiç bölüm takibi yoksa ne zaman izlendiği bilinmez: tarih boş kalır, istatistiği şişirmez. */
export async function fillWatched(contentId: string, at?: string) {
  const { c, eps, events, watched } = await seriesState(contentId);
  if (!c) return;
  const date = at ?? (events.length ? now() : '');
  const add: WatchEvent[] = eps.filter((e) => isAired(c.airing, e) && !watched.has(e.id))
    .map((e) => ({ id: `seen:${e.id}`, contentId, episodeId: e.id, date, ...(date && c.duration ? { minutes: c.duration } : {}) }));
  if (add.length) await db.watchEvents.bulkPut(add);
}

export async function addSeason(contentId: string, season: number, count: number) {
  const existing = await db.episodes.where('contentId').equals(contentId).toArray();
  const have = new Set(existing.filter((e) => e.season === season).map((e) => e.number));
  const add: Episode[] = [];
  for (let n = 1; n <= count; n++) if (!have.has(n)) add.push({ id: episodeKey(contentId, season, n), contentId, season, number: n });
  await db.episodes.bulkPut(add);
}

export async function deleteSeason(contentId: string, season: number) {
  const eps = await db.episodes.where('contentId').equals(contentId).filter((e) => e.season === season).toArray();
  const ids = eps.map((e) => e.id);
  await db.transaction('rw', db.episodes, db.watchEvents, async () => {
    await db.watchEvents.where('episodeId').anyOf(ids).delete();
    await db.episodes.bulkDelete(ids);
  });
  await syncSeriesProgress(contentId);
}

/** Bölümü izlendi olarak işaretler (tekrar izleme yeni olay ekler). */
export async function watchEpisode(contentId: string, episodeId: string, minutes?: number) {
  const first = !(await db.watchEvents.where('episodeId').equals(episodeId).count());
  await db.watchEvents.add({ id: newId(), contentId, episodeId, date: now(), minutes });
  await syncSeriesProgress(contentId, first);
}

/** Bölümün tüm izleme kayıtlarını kaldırır. */
export async function unwatchEpisode(contentId: string, episodeId: string) {
  await db.watchEvents.where('episodeId').equals(episodeId).delete();
  await syncSeriesProgress(contentId);
}

/** Sezonu baştan sona işaretler (izlenmemiş bölümler için). */
export async function watchSeason(contentId: string, season: number) {
  const eps = await db.episodes.where('contentId').equals(contentId).filter((e) => e.season === season).toArray();
  const watched = new Set((await db.watchEvents.where('contentId').equals(contentId).toArray()).map((w) => w.episodeId));
  const t = now();
  const c = await db.contents.get(contentId);
  const add = eps.filter((e) => !watched.has(e.id) && isAired(c?.airing, e));
  await db.watchEvents.bulkAdd(add.map((e) => ({ id: newId(), contentId, episodeId: e.id, date: t, minutes: c?.duration })));
  await syncSeriesProgress(contentId, add.length > 0);
}

export const sortEpisodes = (eps: Episode[]) =>
  [...eps].sort((a, b) => a.season - b.season || a.number - b.number);

/** Spoiler sınırı: baştan itibaren kesintisiz izlenen son bölüm. */
export function spoilerBoundary(eps: Episode[], watchedIds: Set<string>): Episode | undefined {
  let last: Episode | undefined;
  for (const e of sortEpisodes(eps)) {
    if (!watchedIds.has(e.id)) break;
    last = e;
  }
  return last;
}

/** İzlenmemiş ilk bölüm (sıradaki). */
export function nextEpisode(eps: Episode[], watchedIds: Set<string>): Episode | undefined {
  return sortEpisodes(eps).find((e) => !watchedIds.has(e.id));
}

/** Bölüm kayıtlarından ilerlemeyi ve durumu hesaplar.
 * finish: yayını bitmiş dizinin son bölümü yeni izlendiyse "tamamlandı" yapar (yeniden izlemede yapmaz). */
export async function syncSeriesProgress(contentId: string, finish = false) {
  const { c, eps, events, watched } = await seriesState(contentId);
  if (!c || !eps.length) return;
  const count = eps.filter((e) => watched.has(e.id)).length;
  const missing = eps.some((e) => isAired(c.airing, e) && !watched.has(e.id));
  const patch: Partial<Content> = { progress: clampProgress((count / eps.length) * 100), status: c.status };
  if (count > 0 && c.status === 'planned') patch.status = 'in_progress';
  // Bölüm geri alınırsa ya da yeni bölüm çıkarsa yeniden "devam ediyor" olur
  if (c.status === 'completed') { if (missing) patch.status = 'in_progress'; else patch.progress = 100; }
  if (finish && !missing && hasEnded(c.airing) && patch.status === 'in_progress') {
    const last = events.map((w) => w.date).sort().pop();
    Object.assign(patch, { status: 'completed', progress: 100, endDate: last ? today(new Date(last)) : c.endDate });
  }
  await db.contents.update(contentId, { ...patch, updatedAt: now() });
}

/** Aynı bölümün iki cihazda ayrı ayrı eklenmiş kopyalarını birleştirir. Her cihaz aynı kopyayı tutar. */
export async function mergeDuplicateEpisodes() {
  await db.transaction('rw', db.episodes, db.watchEvents, async () => {
    const groups = new Map<string, Episode[]>();
    for (const e of await db.episodes.toArray()) {
      const k = episodeKey(e.contentId, e.season, e.number);
      groups.set(k, [...(groups.get(k) ?? []), e]);
    }
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      const [keep, ...rest] = g.sort((a, b) => (a.id < b.id ? -1 : 1));
      let seen = (await db.watchEvents.where('episodeId').equals(keep.id).count()) > 0;
      for (const e of rest) {
        const ev = await db.watchEvents.where('episodeId').equals(e.id).toArray();
        // Aynı izleme iki kopyada da işaretliyse tekrar izleme gibi sayılmasın
        if (seen) await db.watchEvents.bulkDelete(ev.map((w) => w.id));
        else for (const w of ev) await db.watchEvents.update(w.id, { episodeId: keep.id });
        seen ||= ev.length > 0;
        await db.episodes.delete(e.id);
      }
    }
  });
}

/** Eski sürümün yarım bıraktığı dizileri bir kez düzeltir. */
export async function repairSeries() {
  if (await db.local.get('seriesRepaired')) return;
  for (const c of await db.contents.where('type').equals('series').toArray()) {
    const { eps, events, watched } = await seriesState(c.id);
    if (c.status === 'completed' && !events.length) await fillWatched(c.id);
    else if (c.status === 'in_progress' && eps.length && hasEnded(c.airing) && eps.every((e) => !isAired(c.airing, e) || watched.has(e.id)))
      await syncSeriesProgress(c.id, true);
  }
  await db.local.put({ key: 'seriesRepaired', value: true });
}

export const epLabel = (e: Pick<Episode, 'season' | 'number'>) =>
  `S${String(e.season).padStart(2, '0')}B${String(e.number).padStart(2, '0')}`;
