import { describe, expect, it } from 'vitest';
import { buildEvents, toIcs } from './calendar';
import type { Content, Subscription } from '../db/types';

describe('takvim', () => {
  const series: Content = { id: 's', type: 'series', title: 'Ayak İşleri', originalTitle: 'Ayak İşleri', status: 'in_progress', progress: 10, createdAt: '', updatedAt: '',
    airing: { checkedAt: '', next: { date: '2026-12-10', season: 3, episode: 1 }, upcoming: [{ date: '2026-12-10', season: 3, episode: 1 }, { date: '2026-12-17', season: 3, episode: 2, name: 'Bölüm 2' }] } };
  const sub: Subscription = { id: 'n', name: 'Netflix', amount: 229.99, currency: 'TRY', cadence: 'monthly', status: 'active', nextRenewal: '2026-11-15', createdAt: '', updatedAt: '' };
  it('bölümleri ve yenilemeleri sıralar', () => {
    const ev = buildEvents([series], [sub], '2026-12-03', 40);
    expect(ev.map((e) => [e.date, e.kind])).toEqual([['2026-12-10', 'premiere'], ['2026-12-15', 'renewal'], ['2026-12-17', 'episode']]);
    expect(ev[0].detail).toContain('3. sezon başlıyor');
    expect(ev[2].detail).toBe('3. sezon 2. bölüm');
  });
  it('ics üretir', () => {
    const ics = toIcs(buildEvents([series], [], '2026-12-03'));
    expect(ics).toContain('DTSTART;VALUE=DATE:20261210');
    expect(ics.split('BEGIN:VEVENT').length - 1).toBe(2);
  });
});
