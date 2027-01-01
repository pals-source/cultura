import Dexie, { type EntityTable } from 'dexie';
import type {
  Answer, BookEdition, Collection, CollectionItem, Content, Review, Episode, Knowledge, Post, Quote, Setting, Subscription, WatchEvent,
} from './types';

export const SCHEMA_VERSION = 5;

export interface Tombstone { key: string; table: string; id: string; at: number }
export interface LocalSetting { key: string; value: unknown }

export class CulturaDB extends Dexie {
  contents!: EntityTable<Content, 'id'>;
  editions!: EntityTable<BookEdition, 'id'>;
  quotes!: EntityTable<Quote, 'id'>;
  episodes!: EntityTable<Episode, 'id'>;
  watchEvents!: EntityTable<WatchEvent, 'id'>;
  subscriptions!: EntityTable<Subscription, 'id'>;
  knowledge!: EntityTable<Knowledge, 'id'>;
  settings!: EntityTable<Setting, 'key'>;
  answers!: EntityTable<Answer, 'id'>;
  reviews!: EntityTable<Review, 'id'>;
  collections!: EntityTable<Collection, 'id'>;
  collectionItems!: EntityTable<CollectionItem, 'id'>;
  posts!: EntityTable<Post, 'id'>;
  /** Senkron: silinen kayıtların izi */
  tombstones!: EntityTable<Tombstone, 'key'>;
  /** Bu cihaza özel ayarlar (senkron anahtarı vb.): yedeğe ve senkrona girmez */
  local!: EntityTable<LocalSetting, 'key'>;

  constructor(name = 'cultura') {
    super(name);
    this.version(1).stores({
      contents: 'id, type, status, updatedAt, title',
      editions: 'id, contentId, format',
      quotes: 'id, contentId',
      episodes: 'id, contentId, [contentId+season+number]',
      watchEvents: 'id, contentId, episodeId, date',
      subscriptions: 'id, status, nextRenewal',
      knowledge: 'id, category, updatedAt',
      settings: 'key',
    });
    this.version(2).stores({ tombstones: 'key, at', local: 'key' });
    this.version(3).stores({ answers: 'id, contentId, createdAt', reviews: 'id, due' });
    this.version(4).stores({ collections: 'id, name', collectionItems: 'id, collectionId, contentId' });
    this.version(5).stores({ posts: 'id, createdAt' });
  }
}

export const db = new CulturaDB();

/** Cihazlar arası eşitlenen tablolar (ayarlar cihaza özeldir). */
export const SYNC_TABLES = [
  'contents', 'editions', 'quotes', 'episodes', 'watchEvents', 'subscriptions', 'knowledge', 'answers', 'reviews', 'collections', 'collectionItems', 'posts',
] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

/* ---------- Değişiklik izleme ----------
 * Her kayda `_u` (son değişiklik zamanı, ms) yazılır; silinen kayıtlar için iz (tombstone) tutulur.
 * Uzak veriyi uygularken izleme kapatılır. */
let tracking = true;
const listeners = new Set<() => void>();
export const onLocalChange = (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); };
const notify = () => { if (tracking) listeners.forEach((f) => f()); };

const PENDING = 'cultura.pendingTombstones';
function queueTombstone(table: string, id: string) {
  const t: Tombstone = { key: `${table}:${id}`, table, id, at: Date.now() };
  // localStorage senkron yazılır; uygulama hemen kapansa bile iz kaybolmaz
  try {
    const list = JSON.parse(localStorage.getItem(PENDING) ?? '[]') as Tombstone[];
    list.push(t);
    localStorage.setItem(PENDING, JSON.stringify(list));
  } catch { /* ignore */ }
  setTimeout(() => { flushTombstones().catch(() => {}); }, 0);
}
export async function flushTombstones() {
  const read = (): Tombstone[] => JSON.parse(localStorage.getItem(PENDING) ?? '[]');
  let list: Tombstone[] = [];
  try { list = read(); } catch { return; }
  if (!list.length) return;
  await db.tombstones.bulkPut(list);
  // Yazma sürerken eklenen izler kalsın: çok bölümlü dizide dizinin kendi izi en son gelir
  try {
    const done = new Set(list.map((t) => `${t.key}:${t.at}`));
    const rest = read().filter((t) => !done.has(`${t.key}:${t.at}`));
    if (rest.length) localStorage.setItem(PENDING, JSON.stringify(rest)); else localStorage.removeItem(PENDING);
  } catch { /* ignore */ }
}

export async function withoutTracking<T>(fn: () => Promise<T>): Promise<T> {
  tracking = false;
  try { return await fn(); } finally { tracking = true; }
}

for (const name of SYNC_TABLES) {
  const t = db.table(name);
  t.hook('creating', (_pk, obj) => {
    if (tracking) { (obj as { _u?: number })._u = Date.now(); notify(); }
  });
  t.hook('updating', () => {
    if (!tracking) return undefined;
    notify();
    return { _u: Date.now() };
  });
  t.hook('deleting', (pk) => {
    if (!tracking) return;
    queueTombstone(name, String(pk));
    notify();
  });
}

export const TABLES = [
  'contents', 'editions', 'quotes', 'episodes', 'watchEvents', 'subscriptions', 'knowledge', 'answers', 'reviews', 'collections', 'collectionItems', 'posts', 'settings',
] as const;
export type TableName = (typeof TABLES)[number];

export const newId = () => crypto.randomUUID();
export const now = () => new Date().toISOString();

/** Ask the browser not to evict our data (important on iOS Safari). */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch { /* ignore */ }
  return false;
}

/** Eski kayıtlarda notlara yazılmış "Orijinal adı: X" satırını alana taşır (idempotent). */
export async function migrateOriginalTitles() {
  const rows = await db.contents.filter((c) => !c.originalTitle && !!c.notes?.startsWith('Orijinal adı:')).toArray();
  for (const c of rows) {
    const [first, ...rest] = c.notes!.split('\n');
    await db.contents.update(c.id, { originalTitle: first.replace('Orijinal adı:', '').trim(), notes: rest.join('\n').trim() || undefined });
  }
}
