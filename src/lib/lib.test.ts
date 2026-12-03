import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import { createContent } from '../db/content';
import { exportBackup, parseBackup, restoreBackup } from './backup';
import { monthly, summarize, upcomingRenewal } from './money';
import type { Subscription } from '../db/types';

const sub = (p: Partial<Subscription>): Subscription => ({
  id: Math.random().toString(), name: 'x', amount: 100, currency: 'TRY', cadence: 'monthly', status: 'active',
  createdAt: '', updatedAt: '', ...p,
});

describe('üyelik maliyeti', () => {
  it('yıllığı aya böler, bilinmeyeni sıfır saymaz, para birimlerini karıştırmaz', () => {
    expect(monthly({ amount: 1200, cadence: 'yearly' })).toBe(100);
    expect(monthly({ amount: null, cadence: 'monthly' })).toBeNull();
    const s = summarize([
      sub({ amount: 150 }), sub({ amount: 1200, cadence: 'yearly' }), sub({ amount: 10, currency: 'USD' }),
      sub({ amount: null }), sub({ cadence: 'free', amount: null }), sub({ amount: 99, status: 'cancelled' }),
    ]);
    expect(s.byCurrency).toEqual({ TRY: 250, USD: 10 });
    expect(s.unknown).toBe(1);
    expect(s.free).toBe(1);
  });
  it('geçmiş yenileme tarihini ileri alır', () => {
    expect(upcomingRenewal({ nextRenewal: '2026-10-15', cadence: 'monthly' }, new Date('2026-12-03T10:00:00Z'))).toBe('2026-12-15');
  });
});

describe('yedekleme', () => {
  beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });

  it('dışa aktar → geri yükle kayıpsız', async () => {
    await createContent({ type: 'film', title: 'Babam ve Oğlum', status: 'completed', progress: 100, rating: 9 });
    const b = await exportBackup();
    await db.contents.clear();
    await restoreBackup(parseBackup(JSON.stringify(b)));
    expect((await db.contents.toArray())[0].title).toBe('Babam ve Oğlum');
  });
  it('bozuk dosyada hata verir, mevcut veri korunur', async () => {
    await createContent({ type: 'book', title: 'Tutunamayanlar', status: 'planned', progress: 0 });
    expect(() => parseBackup('{bozuk')).toThrow(/JSON/);
    expect(() => parseBackup('{"app":"baska"}')).toThrow(/Cultura/);
    const bad = await exportBackup();
    (bad.data.contents as unknown[]).push({ id: 'x' });
    expect(() => parseBackup(JSON.stringify(bad))).toThrow(/eksik/);
    expect(await db.contents.count()).toBe(1);
  });
});
