import { beforeEach, describe, expect, it } from 'vitest';
import { db, now } from './db';
import {
  addSeason, applyRules, createContent, deleteContent, saveEdition, spoilerBoundary,
  mergeDuplicateEpisodes, repairSeries, setStatus, sortEpisodes, unwatchEpisode, watchEpisode, watchSeason, epLabel,
} from './content';
import { matches, today } from '../lib/text';
import { daysUntil } from '../lib/money';
import { computeStats, latestYear, yearsWithData } from '../lib/stats';
import type { MediaDetails } from '../lib/tmdb';
import { createFromMedia } from './quickAdd';

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

const base = { title: 'X', status: 'planned' as const, progress: 0 };

describe('iş kuralları', () => {
  it('ilerleme 0–100 aralığında tutulur, tamamlandı %100 yapar', () => {
    expect(applyRules({ progress: 140 }).progress).toBe(100);
    expect(applyRules({ progress: -3 }).progress).toBe(0);
    expect(applyRules({ status: 'completed', progress: 20 }).progress).toBe(100);
  });
  it('puan 1–10 veya boş', () => {
    expect(applyRules({ rating: 14 }).rating).toBe(10);
    expect(applyRules({ rating: undefined }).rating).toBeUndefined();
  });
});

describe('kitap', () => {
  it('sayfa bilgisinden ilerleme hesaplar', async () => {
    const id = await createContent({ ...base, type: 'book' });
    await saveEdition({ contentId: id, format: 'kindle', pagesTotal: 200, pagesRead: 50 });
    const c = await db.contents.get(id);
    expect(c?.progress).toBe(25);
    expect(c?.status).toBe('in_progress');
  });
});

describe('dizi', () => {
  it('bölüm takibi, spoiler sınırı ve tekrar izleme', async () => {
    const id = await createContent({ ...base, type: 'series' });
    await addSeason(id, 1, 4);
    const eps = (await db.episodes.where('contentId').equals(id).toArray()).sort((a, b) => a.number - b.number);
    await watchEpisode(id, eps[0].id);
    await watchEpisode(id, eps[1].id);
    await watchEpisode(id, eps[3].id); // atlanmış bölüm
    await watchEpisode(id, eps[0].id); // tekrar izleme
    const ev = await db.watchEvents.where('contentId').equals(id).toArray();
    expect(ev.length).toBe(4);
    const watched = new Set(ev.map((w) => w.episodeId));
    expect(epLabel(spoilerBoundary(eps, watched)!)).toBe('S01B02');
    expect((await db.contents.get(id))?.progress).toBe(75);
    await unwatchEpisode(id, eps[0].id);
    expect((await db.contents.get(id))?.progress).toBe(50);
  });
  it('içerik silinince bağlı kayıtlar silinir', async () => {
    const id = await createContent({ ...base, type: 'series' });
    await addSeason(id, 1, 2);
    await deleteContent(id);
    expect(await db.episodes.count()).toBe(0);
  });
});

describe('Türkçe arama', () => {
  it('aksan ve büyük/küçük harf bağımsız', () => {
    expect(matches('cagri', 'Çağrı')).toBe(true);
    expect(matches('ISTANBUL', 'İstanbul Hatırası')).toBe(true);
    expect(matches('ılgaz', 'Ilgaz')).toBe(true);
    expect(matches('orhan kitap', 'Kar', 'Orhan Pamuk')).toBe(false);
  });
});

describe('tamamlama', () => {
  const media = (p: object = {}) => ({ title: 'D', providers: [], isDocumentary: false, tmdbId: 'tv/1', seasons: [{ season: 1, episodes: 3 }], airing: { status: 'Ended', lastAired: { date: '2020-01-01', season: 1, episode: 3 }, checkedAt: '' }, ...p }) as unknown as MediaDetails;
  const evs = (id: string) => db.watchEvents.where('contentId').equals(id).toArray();
  const eps = async (id: string) => sortEpisodes(await db.episodes.where('contentId').equals(id).toArray());

  it('bitiş tarihi yazılır, var olan tarih korunur', async () => {
    const a = await createContent({ ...base, type: 'film' });
    await setStatus(a, 'completed');
    const b = await createFromMedia(media({ seasons: [], airing: undefined }), 'film', 'completed');
    const c = await createContent({ ...base, type: 'book', endDate: '2019-05-01' });
    await setStatus(c, 'completed');
    expect([(await db.contents.get(a))?.endDate, (await db.contents.get(b))?.endDate, (await db.contents.get(c))?.endDate]).toEqual([today(), today(), '2019-05-01']);
  });
  it('yayını bitmiş dizinin son bölümü diziyi tamamlar; süren dizi açık kalır', async () => {
    const id = await createFromMedia(media(), 'series');
    for (const e of await eps(id)) await watchEpisode(id, e.id);
    expect(await db.contents.get(id)).toMatchObject({ status: 'completed', progress: 100, endDate: today() });
    const on = await createFromMedia(media({ airing: { status: 'Returning Series', lastAired: { date: '', season: 1, episode: 3 }, checkedAt: '' } }), 'series');
    await watchSeason(on, 1);
    expect((await db.contents.get(on))?.status).toBe('in_progress');
  });
  it('yeniden izlemeye alınan dizi kendiliğinden tamamlanmaz', async () => {
    const id = await createFromMedia(media(), 'series');
    await watchSeason(id, 1);
    await setStatus(id, 'in_progress');
    await watchEpisode(id, (await eps(id))[0].id);
    expect((await db.contents.get(id))?.status).toBe('in_progress');
  });
  it('"İzledim" yayınlanmış bölümleri tarihsiz işaretler, yayınlanmamışı işaretlemez', async () => {
    const id = await createFromMedia(media({ airing: { status: 'Returning Series', lastAired: { date: '', season: 1, episode: 2 }, checkedAt: '' } }), 'series', 'completed');
    expect((await evs(id)).map((w) => w.date)).toEqual(['', '']);
    const s = computeStats(new Date().getFullYear(), await db.contents.toArray(), await evs(id), []);
    expect(s.episodes).toBe(0);
    expect(yearsWithData([], await evs(id))).toEqual([new Date().getFullYear()]);
    expect(latestYear([], [])).toBe(new Date().getFullYear());
    expect(latestYear([{ type: 'film', status: 'completed', endDate: '2020-05-01' } as never], [])).toBe(2020);
    await watchEpisode(id, (await eps(id))[0].id); // tekrar izleme durumu bozmaz
    expect((await db.contents.get(id))?.status).toBe('completed');
  });
  it('eski kayıtları bir kez düzeltir', async () => {
    const id = await createFromMedia(media(), 'series');
    await db.contents.update(id, { status: 'completed' });
    await repairSeries();
    expect((await evs(id)).length).toBe(3);
  });
  it('iki cihazın eklediği aynı bölüm tek kalır', async () => {
    const id = await createContent({ ...base, type: 'series' });
    await addSeason(id, 1, 1);
    const first = (await eps(id))[0].id;
    await db.episodes.clear(); await addSeason(id, 1, 1);
    expect((await eps(id))[0].id).toBe(first);
    // eski sürümden kalan kopya
    await db.episodes.add({ id: 'zzz', contentId: id, season: 1, number: 1 });
    await db.watchEvents.add({ id: 'w', contentId: id, episodeId: 'zzz', date: now() });
    await mergeDuplicateEpisodes();
    expect((await eps(id)).map((e) => e.id)).toEqual([first]);
    expect((await evs(id))[0].episodeId).toBe(first);
  });
});

describe('gün hesabı', () => {
  it('gece yarısından sonra yeni gün sayılır', () => {
    const t = new Date(2027, 0, 2, 1, 0);
    expect(today(t)).toBe('2027-01-02');
    expect(daysUntil('2027-01-02', t)).toBe(0);
    expect(computeStats(2027, [], [{ id: '1', contentId: '1', episodeId: '1', date: new Date(2027, 0, 1, 1).toISOString() }], []).episodes).toBe(1);
  });
});
