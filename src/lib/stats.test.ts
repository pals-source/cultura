import { describe, expect, it } from 'vitest';
import { computeStats } from './stats';
import type { Content } from '../db/types';

const c = (p: Partial<Content>): Content => ({ id: Math.random().toString(), type: 'book', title: 'x', status: 'completed', progress: 100, createdAt: '', updatedAt: '', ...p });

describe('istatistik', () => {
  it('yalnızca o yıl bitenleri sayar, bilinmeyenleri ayırır', () => {
    const b1 = c({ endDate: '2026-03-02', genre: 'Roman', rating: 8 });
    const s = computeStats(2026, [
      b1, c({ endDate: '2025-12-30' }), c({}), c({ type: 'film', endDate: '2026-03-10', duration: 120, genre: 'Dram, Roman', rating: 10 }),
    ], [{ id: 'w', contentId: 's', episodeId: 'e', date: '2026-07-01T10:00:00Z' }], [{ id: 'e', contentId: b1.id, format: 'kindle', pagesTotal: 300 }]);
    expect([s.books, s.pages, s.films, s.filmMinutes, s.episodes, s.episodeMinutesUnknown, s.noEndDate]).toEqual([1, 300, 1, 120, 1, 1, 1]);
    expect(s.monthly[2].done).toBe(2);
    expect(s.genres[0]).toEqual({ name: 'Roman', count: 2 });
    expect(s.avgRating).toBe(9);
  });
});
