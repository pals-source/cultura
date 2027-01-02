import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { db } from '../db/db';
import type { Content } from '../db/types';
import { getSeasonInfo } from './extras';

const c = { id: 'x', title: 'Dizi', type: 'series', externalIds: { tmdb: 'tv/7' } } as Content;
afterEach(() => vi.unstubAllGlobals());

it('bölüm sürelerini alır; süresiz eski kaydı beklemeden yeniler', async () => {
  await db.local.bulkPut([{ key: 'tmdb', value: 'k' }, { key: 'season:7:1', value: { at: Date.now(), eps: [{ number: 1, name: 'Eski' }] } }]);
  const get = vi.fn(async () => new Response('{}', { status: 500 }));
  vi.stubGlobal('fetch', get);
  expect(await getSeasonInfo(c, 1)).toEqual([{ number: 1, name: 'Eski' }]); // ulaşılamazsa eskisi durur

  get.mockImplementation(async () => Response.json({ episodes: [{ episode_number: 1, name: 'Bir', runtime: 52 }, { episode_number: 2, name: 'İki', runtime: null }] }));
  expect((await getSeasonInfo(c, 1)).map((e) => e.minutes)).toEqual([52, undefined]);
  const n = get.mock.calls.length;
  await getSeasonInfo(c, 1);
  expect(get.mock.calls.length).toBe(n);
});
