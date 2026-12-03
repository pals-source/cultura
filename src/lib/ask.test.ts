import { describe, expect, it } from 'vitest';
import { boundaryOf, buildPrompt } from './ask';
import { grade, newReview } from './srs';
import type { Content } from '../db/types';

const c = (p: Partial<Content>): Content => ({ id: '1', type: 'series', title: 'Leyla ile Mecnun', status: 'in_progress', progress: 30, createdAt: '', updatedAt: '', ...p });

describe('soru metni', () => {
  it('dizi için spoiler sınırını bölüm olarak yazar', () => {
    const b = boundaryOf(c({}), { boundary: { id: 'e', contentId: '1', season: 2, number: 5 } });
    expect(b).toBe('S02B05');
    const p = buildPrompt(c({}), 'Erdal neden öyle yaptı?', b);
    expect(p).toContain('S02B05 dahil');
    expect(p).toContain('Sorum: Erdal neden öyle yaptı?');
    expect(p).toContain('uydurma');
    expect(p).not.toContain('Kendi notlarım');
  });
  it('kitap için sayfa, tamamlananda sınır yok; notlar yalnızca istenirse', () => {
    expect(boundaryOf(c({ type: 'book' }), { editions: [{ id: 'x', contentId: '1', format: 'kindle', pagesTotal: 300, pagesRead: 120 }] })).toBe('120/300. sayfa');
    expect(boundaryOf(c({ status: 'completed' }), {})).toBeUndefined();
    expect(buildPrompt(c({ status: 'completed' }), 'Final?', undefined, 'notum')).toContain('Kendi notlarım:\nnotum');
  });
});

describe('tekrar zamanlaması', () => {
  it('bildikçe aralık uzar, bilemeyince başa döner', () => {
    const t = new Date('2026-12-03T10:00:00');
    let r = newReview('k', t);
    r = grade(r, 2, t); expect([r.interval, r.due]).toEqual([1, '2026-12-04']);
    r = grade(r, 2, t); expect(r.interval).toBe(4);
    r = grade(r, 2, t); expect(r.interval).toBe(10);
    r = grade(r, 0, t); expect([r.interval, r.reps, r.lapses]).toEqual([1, 0, 1]);
  });
});
