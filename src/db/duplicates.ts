import { normalize } from '../lib/text';
import type { BookHit } from '../lib/books';
import { fillWatched, syncBookProgress, syncSeriesProgress, deleteContent } from './content';
import { db, now } from './db';
import type { BookEdition, Content, ContentType } from './types';

type Same = Pick<Content, 'type' | 'title'> & Partial<Pick<Content, 'originalTitle' | 'creator' | 'year' | 'externalIds'>>;

const family = (t: ContentType) => (t === 'documentary' ? 'film' : t);
const names = (c: Same) => [c.title, c.originalTitle].map(normalize).filter(Boolean);
const lastNames = (s: string) => s.split(',').map((n) => normalize(n).split(/\s+/).pop()!).filter(Boolean);

/** Aynı eser mi? Kesin kimlik varsa ona, yoksa ada ve yazar/yıla bakılır.
 * strict: kitabın yazarı iki kayıttan yalnızca birinde biliniyorsa aynı sayılmaz. */
export function sameWork(a: Same, b: Same, strict = false): boolean {
  if (family(a.type) !== family(b.type)) return false;
  const [ta, tb] = [a.externalIds?.tmdb, b.externalIds?.tmdb];
  if (ta && tb) return ta === tb;
  const [ia, ib] = [a.externalIds?.isbn, b.externalIds?.isbn];
  if (ia && ia === ib) return true;
  const nb = names(b);
  if (!names(a).some((n) => nb.includes(n))) return false;
  // Yönetmen ve yapımcı adları farklı yazılabildiği için yalnızca yazılı eserlerde karşılaştırılır
  if (a.type === 'book' || a.type === 'article') {
    if (!a.creator || !b.creator) return !strict || a.creator === b.creator;
    const lb = lastNames(b.creator);
    return lastNames(a.creator).some((n) => lb.includes(n));
  }
  return !a.year || !b.year || Math.abs(a.year - b.year) <= 1;
}

export const findSame = (contents: Content[] | undefined, c: Same, strict = false) => contents?.find((x) => sameWork(x, c, strict));

/** Aramada çıkan kitabın arşivdeki kaydı. Başka baskısı da aynı kitaptır; kopya olarak eklenir. */
export const findBook = (contents: Content[] | undefined, h: BookHit) =>
  findSame(contents, { type: 'book', title: h.title, creator: h.authors.join(', ') || undefined, externalIds: h.isbn ? { isbn: h.isbn } : undefined }, true);

/* ---------- Çift kayıtlar ---------- */

const APART = 'notDuplicates';
const pairs = (ids: string[]) => ids.flatMap((a, i) => ids.slice(i + 1).map((b) => [a, b].sort().join('|')));

/** "Bunlar ayrı" denen kayıtlar bu cihazda bir daha önerilmez. */
export async function keepApart(ids: string[]) {
  const old = ((await db.local.get(APART))?.value as string[] | undefined) ?? [];
  await db.local.put({ key: APART, value: [...new Set([...old, ...pairs(ids)])] });
}
export const getApart = async () => ((await db.local.get(APART))?.value as string[] | undefined) ?? [];

/** Birbirinin aynısı görünen kayıtlar; bir gruptakilerin hepsi birbiriyle uyuşur. */
export function findDuplicates(contents: Content[], apart: string[] = []): Content[][] {
  const skip = new Set(apart);
  const groups: Content[][] = [];
  for (const c of [...contents].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const g = groups.find((l) => l.every((x) => sameWork(x, c) && !skip.has([x.id, c.id].sort().join('|'))));
    if (g) g.push(c); else groups.push([c]);
  }
  return groups.filter((g) => g.length > 1);
}

const sameCopy = (a: BookEdition, b: BookEdition) => a.format === b.format && a.isbn === b.isbn && a.pagesTotal === b.pagesTotal;

/** Kayıtları tek kayıtta toplar. Durum, puan ve ad kalan kayıttan gelir; onda boş olanlar ötekilerden dolar.
 * Bölüm izlemeleri, notlar, alıntılar, kopyalar, cevaplar ve koleksiyonlar kaybolmaz. */
export async function mergeContents(keepId: string, dropIds: string[]) {
  await db.transaction('rw', [db.contents, db.editions, db.quotes, db.episodes, db.watchEvents, db.answers, db.collectionItems, db.knowledge], async () => {
    const start = await db.contents.get(keepId);
    if (!start) return;
    const keep: Content = { ...start };
    for (const id of dropIds) {
      const c = id === keepId ? undefined : await db.contents.get(id);
      if (!c) continue;
      const { status, progress, endDate, notes, createdAt, externalIds, ...rest } = c;
      for (const [k, v] of Object.entries(rest)) {
        const cur = keep[k as keyof Content];
        if (v !== undefined && v !== '' && (cur === undefined || cur === '')) Object.assign(keep, { [k]: v });
      }
      keep.externalIds = { ...externalIds, ...keep.externalIds };
      if (notes?.trim() && !keep.notes?.includes(notes.trim())) keep.notes = [keep.notes?.trim(), notes.trim()].filter(Boolean).join('\n\n');
      if (keep.status === 'completed' && status === 'completed') keep.endDate ??= endDate;
      if (keep.type !== 'series' && keep.status === status) keep.progress = Math.max(keep.progress, progress);
      if (createdAt < keep.createdAt) keep.createdAt = createdAt;

      // Bölümler: aynı bölüm iki kayıtta da varsa izleme kalan kayıttakine geçer
      const mine = new Map((await db.episodes.where('contentId').equals(keepId).toArray()).map((e) => [`${e.season}:${e.number}`, e.id]));
      const seen = new Set((await db.watchEvents.where('contentId').equals(keepId).toArray()).map((w) => w.episodeId));
      const events = await db.watchEvents.where('contentId').equals(id).toArray();
      for (const e of await db.episodes.where('contentId').equals(id).toArray()) {
        const key = `${e.season}:${e.number}`;
        let to = mine.get(key);
        if (!to) {
          to = `${keepId}:${key}`;
          await db.episodes.put({ ...e, id: to, contentId: keepId });
          mine.set(key, to);
        }
        // İkisinde de işaretliyse tekrar izleme gibi sayılmasın
        if (!seen.has(to)) for (const w of events.filter((x) => x.episodeId === e.id)) await db.watchEvents.update(w.id, { contentId: keepId, episodeId: to });
      }

      const copies = await db.editions.where('contentId').equals(keepId).toArray();
      for (const e of await db.editions.where('contentId').equals(id).toArray()) {
        const same = copies.find((x) => sameCopy(x, e));
        if (!same) await db.editions.update(e.id, { contentId: keepId });
        else await db.editions.update(same.id, { pagesRead: Math.max(same.pagesRead ?? 0, e.pagesRead ?? 0), shelf: same.shelf ?? e.shelf });
      }
      const quotes = new Set((await db.quotes.where('contentId').equals(keepId).toArray()).map((q) => q.text));
      for (const q of await db.quotes.where('contentId').equals(id).toArray()) if (!quotes.has(q.text)) await db.quotes.update(q.id, { contentId: keepId });
      await db.answers.where('contentId').equals(id).modify({ contentId: keepId });
      for (const i of await db.collectionItems.where('contentId').equals(id).toArray()) {
        const to = `${i.collectionId}:${keepId}`;
        if (!(await db.collectionItems.get(to))) await db.collectionItems.put({ ...i, id: to, contentId: keepId });
      }
      for (const k of await db.knowledge.filter((x) => !!x.relatedContentIds?.includes(id)).toArray())
        await db.knowledge.update(k.id, { relatedContentIds: [...new Set(k.relatedContentIds.map((x) => (x === id ? keepId : x)))] });

      await deleteContent(id); // geride yalnızca fazlalıklar kaldı
    }
    await db.contents.put({ ...keep, updatedAt: now() });
  });
  const c = await db.contents.get(keepId);
  if (c?.type === 'book') await syncBookProgress(keepId);
  // Eski bölümler bugün izlenmiş gibi istatistiğe girmesin diye tarihsiz işaretlenir
  if (c?.type === 'series') await (c.status === 'completed' ? fillWatched(keepId, '') : syncSeriesProgress(keepId));
}

/** En çok emek verilmiş kayıt: izlenen bölüm, sonra ilerleme, puan ve not. */
export function richest(group: Content[], watched: Map<string, number>): Content {
  const score = (c: Content) => (watched.get(c.id) ?? 0) * 1000 + (c.status === 'planned' ? 0 : 500) + (c.rating ? 50 : 0) + (c.notes ? 20 : 0) + c.progress / 10;
  return group.reduce((a, b) => (score(b) > score(a) ? b : a));
}
