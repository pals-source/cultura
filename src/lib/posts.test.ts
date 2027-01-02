import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, withoutTracking } from '../db/db';
import type { Post } from '../db/types';
import { collectWorks, deletePost, fromSaved, getSavedState, getScan, importSaved, removeItem, savedBroken, savePost, startScan, syncSaved, unsent } from './posts';
import { merge, readLocal, samePayload, writeLocal, type Payload } from './sync';

const server = vi.hoisted(() => ({ fetchSaved: vi.fn(), sendSaved: vi.fn(), startVideo: vi.fn(), fetchJob: vi.fn(), forgetJob: vi.fn(), readPost: vi.fn(), startAsk: vi.fn(), Offline: class extends Error {} }));
vi.mock('./server', () => server);
vi.mock('./sync', async (orig) => ({ ...(await orig<object>()), getSyncState: () => ({ status: 'ok' }) }));
const mem = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) };
beforeEach(async () => { await withoutTracking(() => Promise.all(db.tables.map((t) => t.clear()))); mem.clear(); server.readPost.mockRejectedValue(new Error('x')); });

const post = (id: string, items: Post['items']): Post => ({ id, source: 'instagram', items, createdAt: `2027-01-0${id}T00:00:00Z`, updatedAt: '' });
const ROW = { id: 'a', title: 'Kitaplar', source_url: 'https://www.instagram.com/p/DhpZVDlkTmW/?igsh=1', created_at: '2026-12-01T10:00:00+00:00', works: [
  { rank: 2, title: 'Örnek Dizi', medium: 'dizi', year: '2022-present', ext_id: 'tmdb:tv:7', note: 'iyi' }, { rank: 1, title: 'Örnek Kitap', medium: 'kitap', year: null, ext_id: 'ol:x', poster: 'javascript:x' }, { rank: 3, title: 'X', medium: 'oyun' }] };

describe('yapımlar', () => {
  it('aynı yapımı birleştirir, en çok geçeni öne alır', () => {
    const w = collectWorks([
      post('1', [{ type: 'book', title: 'İnsan ve “Herkes”', creator: 'Ayşe Örnek' }, { type: 'film', title: 'Dune', year: 1984 }]),
      post('2', [{ type: 'film', title: 'Dune', year: 2021, tmdbId: 5 }, { type: 'book', title: 'İnsan ve "Herkes"', year: 2020, creator: 'A. Örnek' }]),
      post('3', [{ type: 'film', title: 'Çöl Gezegeni', local: 'Dune', year: 2021 }]),
    ]);
    expect(w.map((x) => [x.s.title, x.s.year, x.posts.length])).toEqual([['Çöl Gezegeni', 2021, 2], ['İnsan ve "Herkes"', 2020, 2], ['Dune', 1984, 1]]);
    expect(w[0].s.tmdbId).toBe(5);
  });
});

describe('Kaydet', () => {
  it('kayıtları çevirir', () => {
    const [p, ...rest] = fromSaved([ROW, null, { id: 'b', created_at: 'x', works: [] }]);
    expect(rest).toEqual([]);
    expect(p).toMatchObject({ id: 'kaydet:a', source: 'instagram', title: 'Kitaplar' });
    expect(p.items).toEqual([{ type: 'book', title: 'Örnek Kitap' }, { type: 'series', title: 'Örnek Dizi', year: 2022, why: 'iyi', tmdbId: 7 }]);
  });
  it('özeti olan podcast gelir, tarif gelmez', () => {
    const none = { ...ROW, works: [], summary: 'Öz' };
    expect(fromSaved([{ ...none, source_url: 'https://podcasts.apple.com/tr/x' }])).toMatchObject([{ source: 'podcast', items: [] }]);
    expect(fromSaved([none, { ...none, summary: null, source_url: 'https://youtu.be/dQw4w9WgXcQ' }])).toEqual([]);
  });
  it('sonradan tamamlanan kayıt güncellenir, burada değiştirilen korunur', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 3600_000 });
    const two = [ROW, { ...ROW, id: 'd', source_url: null }];
    await db.posts.bulkPut(fromSaved(two.map((r) => ({ ...r, works: r.works.slice(0, 1) }))));
    await db.posts.update('kaydet:d', { updatedAt: 'x' });
    server.fetchSaved.mockResolvedValue({ posts: two });
    await importSaved();
    vi.useRealTimers();
    expect((await db.posts.toArray()).map((p) => p.items?.length)).toEqual([2, 1]);
  });
  it('başka cihazda silinen gönderiyi geri getirmez', async () => {
    server.fetchSaved.mockResolvedValue({ posts: [ROW, { ...ROW, id: 'c', source_url: null }] });
    await db.tombstones.put({ key: 'posts:kaydet:c', table: 'posts', id: 'kaydet:c', at: Date.now() });
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 7200_000 });
    await importSaved();
    vi.useRealTimers();
    expect((await db.posts.toArray()).map((p) => p.id)).toEqual(['kaydet:a']);
  });
});

describe('Kaydet’e gönderme', () => {
  const own = { ...post('1', [{ type: 'film', title: 'Dune' }]), id: 'own', url: 'https://www.instagram.com/p/ZZZZZZZZZZZ/' };
  it('yalnızca burada incelenmiş ve gönderilmemiş olanlar gider', () => {
    expect(unsent([own, { ...own, id: 'kaydet:a' }, { ...own, id: 'x', items: undefined }, { ...own, id: 'y', url: undefined }, { ...own, id: 'z', sentAt: '2', scannedAt: '1' }, { ...own, id: 'w', sentAt: '2', scannedAt: '3' }]).map((p) => p.id)).toEqual(['own', 'w']);
  });
  it('gönderilen ikinci kez gitmez, Kaydet’ten geri gelmez', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 10800_000 });
    await db.posts.put(own);
    server.sendSaved.mockResolvedValue({ ok: true });
    server.fetchSaved.mockResolvedValue({ posts: [{ ...ROW, id: 'own', source_url: null }] });
    await syncSaved(); await syncSaved();
    expect(server.sendSaved).toHaveBeenCalledTimes(1);
    expect(server.sendSaved.mock.calls[0][0]).toMatchObject([{ id: 'own', again: false }]);
    await deletePost('own');
    await db.local.delete('kaydet');
    vi.setSystemTime(Date.now() + 3600_000);
    await syncSaved();
    vi.useRealTimers();
    expect(await db.posts.count()).toBe(0);
  });
});

describe('inceleme', () => {
  const url = 'https://www.instagram.com/p/DhpZVDlkTmW/';
  it('sonucu gönderiye yazar; aynı bağlantı ikinci kez kaydedilmez', async () => {
    server.startVideo.mockResolvedValue({}); server.fetchJob.mockResolvedValue({ answer: '{"title":"Başlık","summary":"Öz","items":[{"type":"film","title":"Dune"}]}' });
    const p = await savePost(`${url}?img_index=2`);
    await startScan(p);
    expect(server.startVideo.mock.calls[0][1]).toBe(url);
    expect(await db.posts.get(p.id)).toMatchObject({ title: 'Başlık', summary: 'Öz', items: [{ title: 'Dune' }] });
    expect(await getScan(p.id)).toBeUndefined();
    expect((await savePost(`bak ${url}?x=1`)).id).toBe(p.id);
  });
  it('hata gönderiyi bozmaz, silinen gönderiye sonuç yazılmaz', async () => {
    server.fetchJob.mockResolvedValue({ error: 'olmadı' });
    const p = await savePost(url);
    await startScan(p);
    expect((await getScan(p.id))?.error).toBe('olmadı');
    server.fetchJob.mockImplementation(async () => { await deletePost(p.id); return { answer: '{"items":[]}' }; });
    await startScan(p);
    expect(await db.posts.count()).toBe(0);
    expect(await getScan(p.id)).toBeUndefined();
  });
});

it('gönderi tablosu olmayan eski senkron dosyasıyla birleşir', async () => {
  await savePost('metin');
  const local = await readLocal();
  const remote = JSON.parse(JSON.stringify(local)) as Payload;
  delete (remote.data as Partial<Payload['data']>).posts;
  const m = merge(local, remote);
  expect(samePayload(remote, m)).toBe(false);
  await writeLocal(local, m);
  expect(await db.posts.count()).toBe(1);
});

describe('Kaydet ile birleşme', () => {
  const w = (title: string, day = '01') => ({ rank: 1, title, medium: 'film', created_at: `2026-12-${day}T00:00:00Z` });
  const loose = (...works: object[]) => ({ id: 'elle', created_at: '2026-12-01T00:00:00Z', works });
  let t = Date.now() + 100 * 3600_000;
  const pull = async (...posts: object[]) => { vi.setSystemTime(t += 300_000); server.fetchSaved.mockResolvedValue({ posts }); await importSaved(); };
  const titles = async () => (await db.posts.toArray()).map((p) => p.items?.map((i) => i.title));
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); return () => { vi.useRealTimers(); }; });

  it('listeden çıkarılan geri gelmez, sonradan eklenen gelir', async () => {
    await pull(loose(w('A'), w('B')));
    const p = (await db.posts.get('kaydet:elle'))!;
    await removeItem(p, p.items![0]);
    await pull(loose(w('A'), w('B'), w('C')));
    expect(await titles()).toEqual([['B', 'C']]);
  });
  it('eski sürümde çıkarılmış olan da geri gelmez', async () => {
    await pull(loose(w('A'), w('B')));
    await db.posts.update('kaydet:elle', { items: [{ type: 'film', title: 'B' }], updatedAt: '2026-12-05T00:00:00Z' });
    await pull(loose(w('A'), w('B'), w('C', '09')));
    expect(await titles()).toEqual([['B', 'C']]);
  });
  it('silinen elle eklenenler listesi yalnızca yenilerle döner', async () => {
    await pull(loose(w('A')));
    await deletePost('kaydet:elle');
    await pull(loose(w('A')));
    expect(await titles()).toEqual([]);
    await pull(loose(w('A'), { ...w('C'), created_at: new Date(t + 1000).toISOString() }));
    expect(await titles()).toEqual([['C']]);
  });
  it('incelenmemiş aynı bağlantı ikinci kart olmaz', async () => {
    const url = 'https://youtu.be/abcdefghijk', row = { id: 'z', title: 'V', source_url: 'https://www.youtube.com/watch?v=abcdefghijk', created_at: '2026-12-02T00:00:00Z', works: [w('C')] };
    const p = await savePost(url);
    await pull(row); await pull(row);
    expect((await db.posts.toArray()).map((x) => [x.id, x.items?.length])).toEqual([[p.id, 1]]);
    expect(unsent(await db.posts.toArray())).toEqual([]);
    // Önceden oluşmuş çift kart temizlenir
    await db.posts.bulkPut([...fromSaved([row]), { ...p, items: undefined }]);
    await pull(row);
    expect((await db.posts.toArray()).map((x) => x.id)).toEqual(['kaydet:z']);
  });
  it('başka kategorideki kayıt gizlenir; kategorisi değişince ya da elle eklenince görünür', async () => {
    const row = { id: 'fc', title: 'FC', summary: 'Ö', kind: 'egitim', source_url: 'https://youtube.com/shorts/abcdefghijk', created_at: '2026-12-02T00:00:00Z', works: [] };
    const game = { name: 'FC27', type: 'genel' }, hidden = async () => (await db.posts.get('kaydet:fc'))?.aside;
    // Önceki sürümde alınmış kart da gizlenir
    await db.posts.bulkPut(fromSaved([row]));
    expect(await hidden()).toBeUndefined();
    await pull({ ...row, category: game });
    expect(await hidden()).toBe(true);
    await pull({ ...row, category: { name: 'Tarih', type: 'genel' } });
    expect(await hidden()).toBeUndefined();
    await pull({ ...row, category: game });
    expect((await savePost('https://youtu.be/abcdefghijk')).aside).toBeUndefined();
    await pull({ ...row, category: game });
    expect(await hidden()).toBeUndefined();
    expect(fromSaved([{ ...row, category: { name: 'Claude', type: 'genel' }, works: [w('A')] }, { ...row, category: { name: 'Kitaplar', type: 'kitap' } }, { ...row, category: null }]).map((p) => !!p.aside)).toEqual([true, false, false]);
  });
  it('üst üste hata uyarı verir, düzelince kalkar', async () => {
    const go = async () => { vi.setSystemTime(t += 300_000); await syncSaved(); return savedBroken(await getSavedState()); };
    server.fetchSaved.mockRejectedValue(new Error('alınamadı'));
    expect([await go(), await go(), await go()]).toEqual([false, false, true]);
    server.fetchSaved.mockRejectedValue(new server.Offline());
    expect((await go(), (await getSavedState())?.fails)).toBe(3);
    server.fetchSaved.mockResolvedValue({ posts: [] });
    expect(await go()).toBe(false);
  });
});

it('metin de sunucuda incelenir; yarıda kalan iş geri dönünce alınır', async () => {
  server.startAsk.mockRejectedValue(new server.Offline());
  server.fetchJob.mockResolvedValue({ answer: '{"title":"T","items":[{"type":"film","title":"Dune"}]}' });
  const p = await savePost('Dune izleyin');
  await startScan(p);
  expect(server.startAsk.mock.calls[0][1]).toContain('Dune izleyin');
  expect((await db.posts.get(p.id))?.items).toHaveLength(1);
});
