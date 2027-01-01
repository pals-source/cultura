import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, newId, now } from '../db/db';
import { confirmDelete, Sheet } from './ui';

export async function createCollection(name: string) {
  const t = now();
  const id = newId();
  await db.collections.add({ id, name: name.trim(), createdAt: t, updatedAt: t });
  return id;
}

export async function toggleItem(collectionId: string, contentId: string, on: boolean) {
  const id = `${collectionId}:${contentId}`;
  if (on) await db.collectionItems.put({ id, collectionId, contentId, addedAt: now() });
  else await db.collectionItems.delete(id);
}

/** Gönderiden oluşan listenin kimliği; aynı gönderi ikinci kez eklenince aynı liste güncellenir. */
export const listId = (postId: string) => `post:${postId}`;
export async function saveList(id: string, name: string, contentIds: string[]) {
  await db.transaction('rw', db.collections, db.collectionItems, async () => {
    const t = now();
    if (!(await db.collections.get(id))) await db.collections.add({ id, name, createdAt: t, updatedAt: t });
    await db.collectionItems.bulkPut([...new Set(contentIds)].map((contentId) => ({ id: `${id}:${contentId}`, collectionId: id, contentId, addedAt: t })));
  });
}

/** İçerik sayfasındaki koleksiyon seçici. */
export function CollectionPicker({ contentId }: { contentId: string }) {
  const cols = useLiveQuery(() => db.collections.orderBy('name').toArray(), []) ?? [];
  const mine = new Set((useLiveQuery(() => db.collectionItems.where('contentId').equals(contentId).toArray(), [contentId]) ?? []).map((i) => i.collectionId));
  const [name, setName] = useState('');
  return (
    <div className="stack">
      {cols.length === 0 && <p className="muted" style={{ margin: 0 }}>İlk koleksiyonunu oluştur.</p>}
      <div className="chips" style={{ flexWrap: 'wrap' }}>
        {cols.map((c) => (
          <button key={c.id} className={'chip' + (mine.has(c.id) ? ' on' : '')} aria-pressed={mine.has(c.id)}
            onClick={() => toggleItem(c.id, contentId, !mine.has(c.id))}>
            {mine.has(c.id) ? '✓ ' : ''}{c.name}
          </button>
        ))}
      </div>
      <form className="row" onSubmit={async (e) => {
        e.preventDefault(); if (!name.trim()) return;
        const id = await createCollection(name); await toggleItem(id, contentId, true); setName('');
      }}>
        <input style={{ flex: 1, width: 'auto' }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Yeni koleksiyon, ör. Favoriler" aria-label="Yeni koleksiyon adı" />
        <button className="btn" disabled={!name.trim()}>Ekle</button>
      </form>
    </div>
  );
}

/** Koleksiyonları yeniden adlandırma / silme. */
export function ManageCollections({ onClose }: { onClose: () => void }) {
  const cols = useLiveQuery(() => db.collections.orderBy('name').toArray(), []) ?? [];
  const items = useLiveQuery(() => db.collectionItems.toArray(), []) ?? [];
  return (
    <Sheet title="Koleksiyonlar" onClose={onClose}>
      {cols.length === 0 && <p className="muted">Henüz koleksiyon yok. Bir içeriğin sayfasından oluşturabilirsin.</p>}
      <div className="list">
        {cols.map((c) => (
          <div key={c.id} className="row" style={{ flexWrap: 'nowrap' }}>
            <input defaultValue={c.name} aria-label="Koleksiyon adı"
              onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== c.name && db.collections.update(c.id, { name: e.target.value.trim(), updatedAt: now() })} />
            <span className="small muted" style={{ whiteSpace: 'nowrap' }}>{items.filter((i) => i.collectionId === c.id).length} içerik</span>
            <button className="btn danger" onClick={async () => {
              if (!confirmDelete(`“${c.name}” koleksiyonu (içerikler silinmez)`)) return;
              await db.transaction('rw', db.collections, db.collectionItems, async () => {
                await db.collectionItems.where('collectionId').equals(c.id).delete();
                await db.collections.delete(c.id);
              });
            }}>Sil</button>
          </div>
        ))}
      </div>
    </Sheet>
  );
}
