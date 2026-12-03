import Dexie, { type EntityTable } from 'dexie';
import type {
  BookEdition, Content, Episode, Knowledge, Quote, Setting, Subscription, WatchEvent,
} from './types';

export const SCHEMA_VERSION = 1;

export class CulturaDB extends Dexie {
  contents!: EntityTable<Content, 'id'>;
  editions!: EntityTable<BookEdition, 'id'>;
  quotes!: EntityTable<Quote, 'id'>;
  episodes!: EntityTable<Episode, 'id'>;
  watchEvents!: EntityTable<WatchEvent, 'id'>;
  subscriptions!: EntityTable<Subscription, 'id'>;
  knowledge!: EntityTable<Knowledge, 'id'>;
  settings!: EntityTable<Setting, 'key'>;

  constructor(name = 'cultura') {
    super(name);
    this.version(SCHEMA_VERSION).stores({
      contents: 'id, type, status, updatedAt, title',
      editions: 'id, contentId, format',
      quotes: 'id, contentId',
      episodes: 'id, contentId, [contentId+season+number]',
      watchEvents: 'id, contentId, episodeId, date',
      subscriptions: 'id, status, nextRenewal',
      knowledge: 'id, category, updatedAt',
      settings: 'key',
    });
  }
}

export const db = new CulturaDB();

export const TABLES = [
  'contents', 'editions', 'quotes', 'episodes', 'watchEvents', 'subscriptions', 'knowledge', 'settings',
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
