import { beforeEach, expect, it, vi } from 'vitest';
import { addSeason, createContent, saveEdition, watchEpisode } from './content';
import { db, flushTombstones } from './db';
import { findBook, findDuplicates, getApart, keepApart, mergeContents, richest, sameWork } from './duplicates';
import type { Content } from './types';

beforeEach(async () => {
  const m = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) });
  await Promise.all(db.tables.map((t) => t.clear()));
});
const base = { title: 'X', status: 'planned' as const, progress: 0 };
const all = () => db.contents.toArray();

it('aynı eseri kimlik, ad, yazar ve yılla tanır', () => {
  const s = (p: Partial<Content>) => ({ type: 'series' as const, title: 'MobLand', ...p });
  expect(sameWork(s({ externalIds: { tmdb: 'tv/1' } }), s({ title: 'Başka ad', externalIds: { tmdb: 'tv/1' } }))).toBe(true);
  expect(sameWork(s({ externalIds: { tmdb: 'tv/1' } }), s({ externalIds: { tmdb: 'tv/2' } }))).toBe(false);
  expect(sameWork(s({ year: 1990 }), s({ year: 2024 }))).toBe(false);
  expect(sameWork(s({}), s({ type: 'film' }))).toBe(false);
  const b = (creator?: string) => ({ type: 'book' as const, title: 'İnce Memed', creator });
  expect(sameWork(b('Yaşar Kemal'), b('Y. Kemal'))).toBe(true);
  expect(sameWork({ ...b('Ahmet Ümit'), title: 'Seçme' }, { ...b('Ahmet Hamdi Tanpınar'), title: 'Seçme' })).toBe(false);
  expect([sameWork(b('Yaşar Kemal'), b()), sameWork(b('Yaşar Kemal'), b(), true)]).toEqual([true, false]);
});

it('aramadaki kitabı arşivdekiyle eşler', async () => {
  const id = await createContent({ ...base, type: 'book', title: 'Saatleri Ayarlama Enstitüsü', creator: 'Ahmet Hamdi Tanpınar' });
  expect(findBook(await all(), { title: 'Saatleri ayarlama enstitüsü', authors: ['Ahmet Hamdi Tanpınar'], isbn: '978' } as never)?.id).toBe(id);
  expect(findBook(await all(), { title: 'Huzur', authors: ['Ahmet Hamdi Tanpınar'] } as never)).toBeUndefined();
});

it('"ayrı kalsın" denenleri bir daha önermez', async () => {
  const ids = [await createContent({ ...base, type: 'film' }), await createContent({ ...base, type: 'film' })];
  expect(findDuplicates(await all())).toHaveLength(1);
  await keepApart(ids);
  expect(findDuplicates(await all(), await getApart())).toHaveLength(0);
});

async function mobland() {
  const done = await createContent({ ...base, type: 'series', title: 'MobLand', status: 'completed', rating: 8, notes: 'Harika', endDate: '2026-06-06' });
  const now = await createContent({ ...base, type: 'series', title: 'MobLand', status: 'in_progress', externalIds: { tmdb: 'tv/12' }, notes: 'İkinci sezon',
    airing: { status: 'Returning Series', checkedAt: '', lastAired: { date: '2026-12-30', season: 2, episode: 2 } } });
  await addSeason(done, 1, 2); await addSeason(now, 1, 2); await addSeason(now, 2, 3);
  await watchEpisode(done, `${done}:1:1`);
  for (const e of ['1:1', '1:2', '2:1']) await watchEpisode(now, `${now}:${e}`);
  await db.contents.update(done, { status: 'completed', progress: 100 });
  await db.answers.add({ id: 'a', contentId: done, question: 'S', answer: 'C', createdAt: '', updatedAt: '' });
  await db.collectionItems.add({ id: `k:${done}`, collectionId: 'k', contentId: done, addedAt: '' });
  return { done, now };
}

it('devam eden kayıt kalınca puan, not, cevap ve liste ona geçer', async () => {
  const { done, now } = await mobland();
  const seen = new Map([[done, 1], [now, 3]]);
  expect(richest(await all(), seen).id).toBe(now);
  await mergeContents(now, [done]);
  const [c, ...rest] = await all();
  expect(rest).toEqual([]);
  expect(c).toMatchObject({ id: now, status: 'in_progress', rating: 8, notes: 'İkinci sezon\n\nHarika', progress: 60 });
  expect(c.endDate).toBeUndefined();
  expect(await db.episodes.count()).toBe(5);
  expect(await db.watchEvents.count()).toBe(3);
  expect((await db.answers.get('a'))?.contentId).toBe(now);
  expect((await db.collectionItems.toArray()).map((i) => i.id)).toEqual([`k:${now}`]);
  await flushTombstones();
  expect(await db.tombstones.get(`contents:${done}`)).toBeTruthy();
});

it('biten kayıt kalınca izlenen bölümler taşınır, tarihsizler istatistiğe girmez', async () => {
  const { done, now } = await mobland();
  await mergeContents(done, [now]);
  const [c] = await all();
  expect(c).toMatchObject({ id: done, status: 'completed', rating: 8, endDate: '2026-06-06', progress: 100, externalIds: { tmdb: 'tv/12' } });
  const ev = await db.watchEvents.toArray();
  expect(new Set(ev.map((w) => w.episodeId))).toEqual(new Set(['1:1', '1:2', '2:1', '2:2'].map((k) => `${done}:${k}`)));
  expect(ev.filter((w) => !w.date)).toHaveLength(1);
  expect(ev.every((w) => w.contentId === done)).toBe(true);
});

it('aynı kitabın aynı kopyası bir kez, farklı kopyası ayrıca kalır', async () => {
  const a = await createContent({ ...base, type: 'book' }), b = await createContent({ ...base, type: 'book' });
  await saveEdition({ contentId: a, format: 'physical', isbn: '1', pagesTotal: 200, pagesRead: 0 });
  await saveEdition({ contentId: b, format: 'physical', isbn: '1', pagesTotal: 200, pagesRead: 50 });
  await saveEdition({ contentId: b, format: 'kindle' });
  await mergeContents(a, [b]);
  expect((await db.editions.toArray()).map((e) => [e.contentId, e.format, e.pagesRead])).toEqual(expect.arrayContaining([[a, 'physical', 50], [a, 'kindle', undefined]]));
  expect(await db.editions.count()).toBe(2);
  expect(await db.contents.get(a)).toMatchObject({ status: 'in_progress', progress: 25 });
});
