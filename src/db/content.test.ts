import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import {
  addSeason, applyRules, createContent, deleteContent, saveEdition, spoilerBoundary,
  unwatchEpisode, watchEpisode, epLabel,
} from './content';
import { matches } from '../lib/text';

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
