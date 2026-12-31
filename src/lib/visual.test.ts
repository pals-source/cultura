import { describe, expect, it } from 'vitest';
import type { Content } from '../db/types';
import { mapCast } from './tmdb';
import { findCast, layout, MAP, parseVisual, visualKind, visualText } from './visual';

const c = (o: Partial<Content>) => ({ type: 'series', status: 'in_progress', progress: 40, title: 'X', ...o }) as Content;

describe('görselli cevap', () => {
  it('hangi soruda kullanılır', () => {
    expect(visualKind(c({}), 'characters', 'S01B02')).toBe('people');
    expect(visualKind(c({}), 'summary', 'S01B02')).toBe('steps');
    expect(visualKind(c({ status: 'planned' }), 'summary', '%0')).toBeNull();
    expect(visualKind(c({}), 'summary', 'henüz hiç bölüm izlenmedi')).toBeNull();
    expect(visualKind(c({ type: 'podcast' }), 'summary', undefined)).toBeNull();
  });
  it('kişileri ve bağları doğrular', () => {
    const v = parseVisual('```json\n{"people":[{"name":"Mark","role":"Şef"},{"name":"mark"},{"name":"Helly","role":"Yeni"},{"role":"adsız"}],"links":[{"a":"mark","b":"Helly","label":"ekip","bond":"zzz"},{"a":"Helly","b":"Mark","label":"tekrar"},{"a":"Mark","b":"Yok","label":"x"}]}\n```', 'people')!;
    expect(v.people.map((p) => p.name)).toEqual(['Mark', 'Helly']);
    expect(v.links).toEqual([{ a: 'Mark', b: 'Helly', label: 'ekip', bond: 'diger' }]);
    expect(visualText(v)).toBe('Mark: Şef\nHelly: Yeni\n\nMark ve Helly: ekip');
    for (const bad of ['yok', '{"people":[]}', '{"people":[{"name":"A"']) expect(parseVisual(bad, 'people')).toBeNull();
  });
  it('kaldığı yerden sonraki adımları ve yalnız onlarda geçen kişileri atar', () => {
    const s = (season: number, episode: number, who: string) => ({ title: 't', text: `${season}-${episode}`, who: [who], season, episode });
    const raw = JSON.stringify({ people: [{ name: 'A' }, { name: 'B' }], steps: [s(1, 9, 'A'), s(2, 3, 'A'), s(2, 4, 'B'), s(3, 1, 'B')] });
    const v = parseVisual(raw, 'steps', 'S02B03')!;
    expect(v.steps!.map((x) => x.text)).toEqual(['1-9', '2-3']);
    expect(v.people.map((p) => p.name)).toEqual(['A']);
    expect(parseVisual(raw, 'steps')!.steps).toHaveLength(4);
  });
  it('oyuncuyu bulur, seslendireni ayırır', () => {
    const cast = mapCast({ cast: [
      { name: 'Adam Scott', order: 0, profile_path: '/a.jpg', roles: [{ character: 'Mark Scout' }] },
      { name: 'Jen Tullock', order: 1, roles: [{ character: 'Devon Scout-Hale' }] },
      { name: 'Rumi Hiiragi', order: 2, profile_path: '/r.jpg', character: 'Chihiro (voice)' },
    ] });
    expect(findCast({ name: 'Mark S.', role: '' }, cast)).toBeUndefined();
    expect(findCast({ name: 'Mark S.', role: '', actor: 'Adam Scott' }, cast)?.name).toBe('Adam Scott');
    expect(findCast({ name: 'Mark', role: '', actor: 'Yanlış Kişi' }, cast)?.name).toBe('Adam Scott');
    expect(findCast({ name: 'Scout', role: '' }, cast)).toBeUndefined(); // iki aday
    expect(findCast({ name: 'Chihiro', role: '' }, cast)).toMatchObject({ voice: true, characters: ['Chihiro'] });
    expect(cast[0].voice).toBeUndefined();
  });
  it('harita sınırların içinde kalır, en bağlı kişi ortadadır', () => {
    const l = (a: string, b: string) => ({ a, b, label: 'x', bond: 'is' });
    for (let n = 1; n < 10; n++) {
      const s = layout(Array.from({ length: n }, (_, i) => l(`k${i}`, 'M')));
      expect(s[0]).toMatchObject(n > 1 ? { name: 'M', center: true } : { center: true });
      expect(s).toHaveLength(Math.min(n + 1, MAP.max));
      for (const p of s) { expect(p.x).toBeGreaterThanOrEqual(56); expect(p.x).toBeLessThanOrEqual(MAP.w - 56); expect(p.y).toBeGreaterThanOrEqual(40); expect(p.y).toBeLessThanOrEqual(MAP.h - 80); }
    }
    expect(layout([])).toEqual([]);
  });
});
