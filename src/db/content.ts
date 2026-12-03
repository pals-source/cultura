import { db, newId, now } from './db';
import type { BookEdition, Content, Episode, Quote, Status } from './types';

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

export async function setStatus(id: string, status: Status) {
  await updateContent(id, { status });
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

export async function addSeason(contentId: string, season: number, count: number) {
  const existing = await db.episodes.where('contentId').equals(contentId).toArray();
  const have = new Set(existing.filter((e) => e.season === season).map((e) => e.number));
  const add: Episode[] = [];
  for (let n = 1; n <= count; n++) if (!have.has(n)) add.push({ id: newId(), contentId, season, number: n });
  await db.episodes.bulkAdd(add);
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
  await db.watchEvents.add({ id: newId(), contentId, episodeId, date: now(), minutes });
  await syncSeriesProgress(contentId);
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
  await db.watchEvents.bulkAdd(
    eps.filter((e) => !watched.has(e.id)).map((e) => ({ id: newId(), contentId, episodeId: e.id, date: t })),
  );
  await syncSeriesProgress(contentId);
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

export async function syncSeriesProgress(contentId: string) {
  const eps = await db.episodes.where('contentId').equals(contentId).toArray();
  if (!eps.length) return;
  const watched = new Set((await db.watchEvents.where('contentId').equals(contentId).toArray()).map((w) => w.episodeId));
  const count = eps.filter((e) => watched.has(e.id)).length;
  const c = await db.contents.get(contentId);
  if (!c) return;
  const progress = clampProgress((count / eps.length) * 100);
  let status = c.status;
  if (count > 0 && status === 'planned') status = 'in_progress';
  // "tamamlandı" ilerlemeyi %100'e kilitlediği için, bölüm geri alınırsa devam ediyora döner
  if (status === 'completed' && count < eps.length) status = 'in_progress';
  await db.contents.update(contentId, { progress, status, updatedAt: now() });
}

export const epLabel = (e: Pick<Episode, 'season' | 'number'>) =>
  `S${String(e.season).padStart(2, '0')}B${String(e.number).padStart(2, '0')}`;
