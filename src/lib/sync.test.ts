import { beforeEach, describe, expect, it } from 'vitest';
import { db, flushTombstones, withoutTracking } from '../db/db';
import { addSeason, createContent, deleteContent, updateContent, watchSeason } from '../db/content';
import { merge, readLocal, writeLocal, type Payload } from './sync';
import { exportBackup, restoreBackup } from './backup';

// localStorage yok (node) → basit bir sahte
const mem = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k),
};

beforeEach(async () => { await withoutTracking(() => Promise.all(db.tables.map((t) => t.clear()))); mem.clear(); });
const tick = () => new Promise((r) => setTimeout(r, 5));

describe('senkron birleştirme', () => {
  it('kayıt bazında son değişiklik kazanır, iki cihazın yeni kayıtları birleşir', async () => {
    const id = await createContent({ type: 'book', title: 'Eski', status: 'planned', progress: 0 });
    const a = await readLocal();
    // B cihazı: aynı kaydı daha sonra düzenlemiş + yeni kayıt eklemiş
    const remote: Payload = JSON.parse(JSON.stringify(a));
    remote.data.contents[0] = { ...remote.data.contents[0], title: 'Yeni', _u: Date.now() + 1000 };
    remote.data.contents.push({ id: 'b1', type: 'film', title: 'Uzak film', status: 'planned', progress: 0, _u: 5 } as any);
    const m = merge(a, remote);
    await writeLocal(a, m);
    expect((await db.contents.get(id))?.title).toBe('Yeni');
    expect(await db.contents.count()).toBe(2);
  });

  it('silme diğer cihaza yayılır, sonradan düzenlenen kayıt silmeyi yener', async () => {
    const id = await createContent({ type: 'book', title: 'X', status: 'planned', progress: 0 });
    const id2 = await createContent({ type: 'book', title: 'Y', status: 'planned', progress: 0 });
    const remoteBefore = await readLocal(); // diğer cihaz bu hâli görmüş
    await tick();
    await db.contents.delete(id);
    await flushTombstones();
    expect(await db.tombstones.count()).toBe(1);
    const local = await readLocal();
    // diğer cihaz, id2'yi silmiş ama biz id2'yi daha sonra düzenlemişiz
    remoteBefore.tombstones.push({ key: `contents:${id2}`, table: 'contents', id: id2, at: Date.now() - 1 });
    await tick();
    await updateContent(id2, { title: 'Y2' });
    const local2 = await readLocal();
    const m = merge(local2, remoteBefore);
    expect(m.data.contents.map((c) => c.id)).toEqual([id2]);
    await writeLocal(local2, m);
    expect(await db.contents.get(id)).toBeUndefined();
    expect((await db.contents.get(id2))?.title).toBe('Y2');
    expect(local.tombstones.length).toBe(1);
  });

  it('çok bölümlü dizi silinince senkronla geri gelmez', async () => {
    const id = await createContent({ type: 'series', title: 'MobLand', status: 'in_progress', progress: 0 });
    const other = await createContent({ type: 'series', title: 'MobLand', status: 'completed', progress: 100, rating: 8 });
    await addSeason(id, 1, 20);
    await watchSeason(id, 1);
    const remote = await readLocal();
    await tick();
    await deleteContent(id);
    await tick();
    const m = merge(await readLocal(), remote);
    expect(m.data.contents.map((c) => c.id)).toEqual([other]);
    expect([m.data.episodes.length, m.data.watchEvents.length]).toEqual([0, 0]);
  });

  it('uzak veriyi uygulamak yeni iz/değişiklik üretmez', async () => {
    const T0 = Date.now() - 1000;
    const a = await readLocal();
    const remote: Payload = { ...a, data: { ...a.data, contents: [{ id: 'r', type: 'book', title: 'R', status: 'planned', progress: 0, _u: T0 } as any] } };
    await writeLocal(a, merge(a, remote));
    expect(((await db.contents.get('r')) as any)?._u).toBe(T0);
    await writeLocal(await readLocal(), merge(await readLocal(), { ...remote, data: { ...remote.data, contents: [] }, tombstones: [{ key: 'contents:r', table: 'contents', id: 'r', at: T0 + 1 }] }));
    await flushTombstones();
    expect(await db.contents.count()).toBe(0);
    expect((await db.tombstones.toArray()).map((t) => t.at)).toEqual([T0 + 1]);
  });

  it('yedekten geri yükleme sonrası veriler korunur ve iz bırakmaz', async () => {
    await createContent({ type: 'book', title: 'K', status: 'planned', progress: 0 });
    const b = await exportBackup();
    await restoreBackup(b);
    await flushTombstones();
    expect(await db.contents.count()).toBe(1);
    expect(await db.tombstones.count()).toBe(0);
  });

  it('Öneriler bölümünden eski yedek gönderilere dokunmaz', async () => {
    const b = await exportBackup();
    delete (b.data as Partial<typeof b.data>).posts;
    await db.posts.add({ id: 'kaydet:a', source: 'other', createdAt: '1', updatedAt: '1' });
    await createContent({ type: 'book', title: 'Sonradan', status: 'planned', progress: 0 });
    await restoreBackup(b);
    await flushTombstones();
    expect([await db.contents.count(), await db.posts.count()]).toEqual([0, 1]);
    expect((await db.tombstones.toArray()).map((t) => t.table)).toEqual(['contents']);
  });

  it('yedekten sonra eklenenler geri yüklemeden sonra senkronla geri gelmez', async () => {
    const old = await createContent({ type: 'book', title: 'Yedekte', status: 'planned', progress: 0 });
    const gone = await createContent({ type: 'book', title: 'Yedekten sonra silinen', status: 'planned', progress: 0 });
    const b = await exportBackup();
    await db.contents.delete(gone); await flushTombstones();
    await createContent({ type: 'film', title: 'Sonradan', status: 'planned', progress: 0 });
    const remote = await readLocal();
    await restoreBackup(b);
    const m = merge(await readLocal(), remote);
    expect(m.data.contents.map((c) => c.id).sort()).toEqual([old, gone].sort());
  });
});
