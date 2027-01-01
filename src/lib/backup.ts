import { db, flushTombstones, SCHEMA_VERSION, SYNC_TABLES, TABLES, withoutTracking, type TableName } from '../db/db';

export const BACKUP_APP = 'cultura';

export interface Backup {
  app: typeof BACKUP_APP;
  schemaVersion: number;
  exportedAt: string;
  data: Record<TableName, unknown[]>;
}

export async function exportBackup(): Promise<Backup> {
  const data = {} as Record<TableName, unknown[]>;
  await db.transaction('r', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) data[t] = await db.table(t).toArray();
  });
  return { app: BACKUP_APP, schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), data };
}

const REQUIRED: Partial<Record<TableName, string[]>> = {
  contents: ['id', 'type', 'title', 'status'],
  editions: ['id', 'contentId', 'format'],
  quotes: ['id', 'contentId', 'text'],
  episodes: ['id', 'contentId', 'season', 'number'],
  watchEvents: ['id', 'contentId', 'episodeId', 'date'],
  subscriptions: ['id', 'name', 'cadence', 'status'],
  knowledge: ['id', 'title', 'category'],
  answers: ['id', 'contentId', 'question'],
  reviews: ['id', 'due'],
  collections: ['id', 'name'],
  collectionItems: ['id', 'collectionId', 'contentId'],
  posts: ['id', 'source', 'createdAt'],
  settings: ['key'],
};

/** Yedek dosyasını doğrular; hatalıysa açıklayıcı bir hata fırlatır. */
export function validateBackup(raw: unknown): Backup {
  if (!raw || typeof raw !== 'object') throw new Error('Dosya geçerli bir JSON nesnesi değil.');
  const b = raw as Partial<Backup>;
  if (b.app !== BACKUP_APP) throw new Error('Bu dosya bir Cultura yedeği değil.');
  if (typeof b.schemaVersion !== 'number') throw new Error('Yedekte şema sürümü yok.');
  if (b.schemaVersion > SCHEMA_VERSION)
    throw new Error('Yedek, uygulamanın daha yeni bir sürümünden. Önce uygulamayı güncelle.');
  if (!b.data || typeof b.data !== 'object') throw new Error('Yedekte veri bölümü yok.');
  for (const t of TABLES) {
    const rows = (b.data as Record<string, unknown>)[t] ?? [];
    if (!Array.isArray(rows)) throw new Error(`“${t}” bölümü liste değil.`);
    const req = REQUIRED[t] ?? [];
    rows.forEach((r, i) => {
      if (!r || typeof r !== 'object') throw new Error(`“${t}” içinde ${i + 1}. kayıt bozuk.`);
      for (const k of req)
        if ((r as Record<string, unknown>)[k] === undefined)
          throw new Error(`“${t}” içinde ${i + 1}. kayıtta “${k}” eksik.`);
    });
  }
  return b as Backup;
}

export function parseBackup(text: string): Backup {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('Dosya okunamadı: JSON biçimi bozuk.'); }
  return validateBackup(raw);
}

/** Tüm veriyi yedekle değiştirir. Tek işlem: hata olursa mevcut veri korunur.
    Yedek alındığında henüz olmayan bölümlere (ör. Öneriler) dokunulmaz; yoksa eski yedek onları her cihazdan silerdi. */
export async function restoreBackup(b: Backup) {
  await flushTombstones();
  const tables = [...TABLES.map((t) => db.table(t)), db.tombstones];
  let stamp = Date.now();
  // Geri yüklenen veri bu cihazın en güncel hâli sayılır (senkronda diğer cihazlara yayılır)
  await withoutTracking(() => db.transaction('rw', tables, async () => {
    // Saati ileri bir cihazdan gelmiş kayıtlar da geride kalsın
    const before = new Map<TableName, string[]>();
    for (const t of SYNC_TABLES) {
      const old = (await db.table(t).toArray()) as { id: string; _u?: number }[];
      before.set(t, old.map((r) => r.id));
      for (const r of old) stamp = Math.max(stamp, (r._u ?? 0) + 1);
    }
    for (const t of TABLES) {
      if (!b.data[t]) continue;
      const keep = new Set(((b.data[t] ?? []) as { id?: string }[]).map((r) => r.id));
      // Yedekte olmayanların silindiği diğer cihazlara da bildirilir; yoksa senkron onları geri getirir
      const gone = (before.get(t) ?? []).filter((id) => !keep.has(id));
      if (gone.length) await db.tombstones.bulkPut(gone.map((id) => ({ key: `${t}:${id}`, table: t, id, at: stamp })));
      await db.tombstones.bulkDelete([...keep].map((id) => `${t}:${id}`));
      await db.table(t).clear();
      const rows = ((b.data[t] ?? []) as object[]).map((r) => (t === 'settings' ? r : { ...r, _u: stamp }));
      if (rows.length) await db.table(t).bulkAdd(rows);
    }
  }));
}

export function counts(b: Backup) {
  return Object.fromEntries(TABLES.map((t) => [t, (b.data[t] ?? []).length])) as Record<TableName, number>;
}

export async function downloadBackup() {
  const b = await exportBackup();
  const blob = new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' });
  const name = `cultura-yedek-${b.exportedAt.slice(0, 10)}.json`;
  const file = new File([blob], name, { type: 'application/json' });
  // iOS'ta paylaşım menüsü (Dosyalar'a kaydet) daha güvenilir
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); await markBackup(); return; }
    catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  await markBackup();
}

async function markBackup() {
  await db.settings.put({ key: 'lastBackup', value: new Date().toISOString() });
}
