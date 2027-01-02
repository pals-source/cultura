import { beforeEach, expect, it, vi } from 'vitest';
import { db } from '../db/db';
import { imdbKey, loadRatings, ratingText } from './imdb';

const h = vi.hoisted(() => ({ id: vi.fn(), ratings: vi.fn() }));
vi.mock('./tmdb', () => ({ getImdbId: h.id }));
vi.mock('./server', () => ({ fetchRatings: h.ratings }));
const read = async (t: string) => (await db.local.get(imdbKey(t)))?.value;

beforeEach(async () => {
  await db.local.clear();
  h.id.mockReset().mockImplementation(async (t: string) => (t === 'tv/2' ? undefined : `tt${t.split('/')[1].padStart(7, '0')}`));
  h.ratings.mockReset().mockResolvedValue({ tt0000001: [8.4, 1200] });
});

it('puanları tek istekte alır ve saklar; IMDb kaydı ya da puanı olmayan boş kalır', async () => {
  await loadRatings(['movie/1', 'tv/2', 'movie/3']);
  expect(h.ratings.mock.calls).toEqual([[['tt0000001', 'tt0000003']]]);
  expect(await read('movie/1')).toMatchObject({ id: 'tt0000001', rating: 8.4, votes: 1200 });
  expect((await read('tv/2') as { rating?: number }).rating).toBeUndefined();
  await loadRatings(['movie/1', 'tv/2', 'movie/3']);
  expect(h.ratings).toHaveBeenCalledTimes(1);
});
it('eskiyen puanı bilinen kimlikle yeniler, ulaşılamazsa eskisini korur', async () => {
  const old = { at: 0, id: 'tt0000001', rating: 8.1, votes: 9 };
  await db.local.put({ key: imdbKey('movie/1'), value: old });
  h.ratings.mockRejectedValueOnce(new Error('kapalı'));
  await expect(loadRatings(['movie/1'])).rejects.toThrow();
  expect(await read('movie/1')).toEqual(old);
  await loadRatings(['movie/1']);
  expect(await read('movie/1')).toMatchObject({ rating: 8.4 });
  expect(h.id).not.toHaveBeenCalled();
});
it('alınamayan tek kayıt ötekilerin puanını engellemez, bağlantı yoksa hepsi beklemeye alınır', async () => {
  h.id.mockImplementation(async (t: string) => { if (t === 'tv/99') throw new Error('TMDB hatası (404).'); return 'tt0000001'; });
  await loadRatings(['tv/99', 'movie/1']);
  expect(await read('movie/1')).toMatchObject({ rating: 8.4 });
  expect(await read('tv/99')).toBeUndefined();
  await loadRatings(['tv/99']);
  expect(h.id.mock.calls.filter(([t]) => t === 'tv/99')).toHaveLength(1);
  h.id.mockRejectedValue(new Error('kapalı'));
  await expect(loadRatings(['movie/5', 'movie/6'])).rejects.toThrow('kapalı');
});
it('puanı Türkçe ondalıkla yazar', () => { expect([ratingText(8), ratingText(8.45)]).toEqual(['8,0', '8,5']); });
