import { describe, expect, it } from 'vitest';
import { buildDigest, istanbulToday, nextRenewal } from './digest';

describe('günlük bildirim', () => {
  it('bugünkü bölüm, yarınki yenileme ve kartları özetler', () => {
    const d = buildDigest({
      contents: [{ id: 's', type: 'series', title: 'Ayı', originalTitle: 'The Bear', status: 'in_progress', airing: { next: { date: '2026-12-04', season: 4, episode: 1 } } }],
      episodes: [], watchEvents: [],
      subscriptions: [{ id: 'n', name: 'Netflix', status: 'active', cadence: 'monthly', nextRenewal: '2026-11-05', amount: 229.99, currency: 'TRY' }],
      knowledge: [{ id: 'k', question: 'Q', answer: 'A' }], reviews: [],
    }, '2026-12-04');
    expect(d?.body.split('\n')).toEqual(['Bugün yayında: The Bear S04B01', 'Netflix yarın yenileniyor (229.99 TRY)', '1 bilgi kartı tekrar bekliyor']);
  });
  it('söylenecek bir şey yoksa bildirim yok', () => {
    expect(buildDigest({ contents: [], episodes: [], watchEvents: [], subscriptions: [], knowledge: [], reviews: [] }, '2026-12-04')).toBeNull();
  });
  it('tarih yardımcıları', () => {
    expect(nextRenewal('2026-01-31', 'monthly', '2026-12-04')).toBe('2026-12-31');
    expect(nextRenewal('2026-01-31', 'monthly', '2026-02-10')).toBe('2026-02-28');
    expect(nextRenewal('2025-03-10', 'yearly', '2026-12-04')).toBe('2027-03-10');
    expect(istanbulToday(new Date('2026-12-03T22:30:00Z'))).toBe('2026-12-04');
  });
});
