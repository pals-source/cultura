import { db, flushTombstones, onLocalChange, SCHEMA_VERSION, SYNC_TABLES, withoutTracking, type SyncTable, type Tombstone } from '../db/db';

/* GitHub'daki özel bir repoda tek bir data.json dosyası üzerinden cihazlar arası eşitleme.
 * Birleştirme: kayıt bazında son değişiklik kazanır (_u), silmeler tombstone ile yayılır. */

export interface SyncConfig { token: string; repo: string } // repo: "kullanici/cultura-data"
export type Row = { id: string; _u?: number } & Record<string, unknown>;
export interface Payload {
  app: 'cultura';
  schemaVersion: number;
  updatedAt: string;
  data: Record<SyncTable, Row[]>;
  tombstones: Tombstone[];
}
export interface SyncState { status: 'off' | 'idle' | 'syncing' | 'ok' | 'error' | 'offline'; at?: string; error?: string }

const FILE = 'data.json';
const TOMBSTONE_TTL = 180 * 86400000;

/* ---------- Saf birleştirme (test edilebilir) ---------- */

export function merge(a: Payload | null, b: Payload | null, nowMs = Date.now()): Payload {
  const tomb = new Map<string, Tombstone>();
  for (const t of [...(a?.tombstones ?? []), ...(b?.tombstones ?? [])]) {
    if (nowMs - t.at > TOMBSTONE_TTL) continue;
    const cur = tomb.get(t.key);
    if (!cur || t.at > cur.at) tomb.set(t.key, t);
  }
  const data = {} as Record<SyncTable, Row[]>;
  for (const name of SYNC_TABLES) {
    const m = new Map<string, Row>();
    for (const r of [...(a?.data[name] ?? []), ...(b?.data[name] ?? [])]) {
      const cur = m.get(r.id);
      if (!cur || (r._u ?? 0) > (cur._u ?? 0)) m.set(r.id, r);
    }
    data[name] = [...m.values()].filter((r) => {
      const t = tomb.get(`${name}:${r.id}`);
      return !t || (r._u ?? 0) > t.at;
    });
  }
  return { app: 'cultura', schemaVersion: SCHEMA_VERSION, updatedAt: new Date(nowMs).toISOString(), data, tombstones: [...tomb.values()] };
}

/** İçerik farkı var mı (updatedAt hariç). */
export function samePayload(a: Payload | null, b: Payload | null) {
  if (!a || !b) return false;
  const key = (p: Payload) => JSON.stringify([
    SYNC_TABLES.map((t) => [...(p.data[t] ?? [])].sort((x, y) => x.id.localeCompare(y.id)).map((r) => `${r.id}:${r._u ?? 0}`)),
    [...p.tombstones].map((t) => `${t.key}:${t.at}`).sort(),
  ]);
  return key(a) === key(b);
}

/* ---------- Yerel veri ---------- */

export async function readLocal(): Promise<Payload> {
  await flushTombstones();
  const data = {} as Record<SyncTable, Row[]>;
  for (const t of SYNC_TABLES) data[t] = (await db.table(t).toArray()) as Row[];
  return { app: 'cultura', schemaVersion: SCHEMA_VERSION, updatedAt: new Date().toISOString(), data, tombstones: await db.tombstones.toArray() };
}

export async function writeLocal(local: Payload, merged: Payload) {
  await withoutTracking(() => db.transaction('rw', [...SYNC_TABLES.map((t) => db.table(t)), db.tombstones], async () => {
    for (const t of SYNC_TABLES) {
      const before = new Map(local.data[t].map((r) => [r.id, r]));
      const keep = new Set(merged.data[t].map((r) => r.id));
      const changed = merged.data[t].filter((r) => {
        const old = before.get(r.id);
        return !old || (old._u ?? 0) !== (r._u ?? 0);
      });
      const removed = local.data[t].filter((r) => !keep.has(r.id)).map((r) => r.id);
      if (changed.length) await db.table(t).bulkPut(changed);
      if (removed.length) await db.table(t).bulkDelete(removed);
    }
    // Yalnızca süresi dolanları at: bu sırada yapılan silmelerin izi kaybolmasın
    const live = new Set(merged.tombstones.map((t) => t.key));
    await db.tombstones.bulkDelete(local.tombstones.filter((t) => !live.has(t.key)).map((t) => t.key));
    if (merged.tombstones.length) await db.tombstones.bulkPut(merged.tombstones);
  }));
}

/* ---------- GitHub ---------- */

class GitHubError extends Error { constructor(msg: string, public status: number) { super(msg); } }

async function gh(cfg: SyncConfig, path: string, init: RequestInit = {}, accept = 'application/vnd.github+json') {
  const res = await fetch(`https://api.github.com/repos/${cfg.repo}${path ? "/" + path : ""}`, {
    ...init,
    cache: 'no-store',
    headers: { Authorization: `Bearer ${cfg.token}`, Accept: accept, 'X-GitHub-Api-Version': '2022-11-28', ...(init.headers ?? {}) },
  });
  if (!res.ok && res.status !== 404) {
    const msg =
      res.status === 401 ? 'GitHub anahtarı tanımadı (geçersiz, silinmiş ya da süresi dolmuş). Anahtarı GitHub\'dan yeniden kopyala ya da yeni bir anahtar oluştur.' :
      res.status === 403 ? 'Anahtarın bu repoya yazma izni yok (Contents: Read and write gerekli).' :
      res.status === 409 || res.status === 422 ? 'Çakışma' :
      `GitHub hatası (${res.status}).`;
    throw new GitHubError(msg, res.status);
  }
  return res;
}

function toBase64(s: string) {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromBase64(b64: string) {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

async function fetchRemote(cfg: SyncConfig): Promise<{ sha?: string; payload: Payload | null }> {
  const meta = await gh(cfg, `contents/${FILE}`);
  if (meta.status === 404) {
    // Repo mu yok, dosya mı? Repo yoksa açık hata ver.
    const repo = await gh(cfg, '');
    if (repo.status === 404) throw new GitHubError(`“${cfg.repo}” reposu bulunamadı ya da anahtarın erişimi yok.`, 404);
    return { payload: null };
  }
  const info = (await meta.json()) as { sha: string; content?: string; encoding?: string };
  const sha = info.sha;
  // ≤1 MB: içerik meta yanıtında base64 gelir; daha büyükse git blob API'si
  let b64 = info.encoding === 'base64' && info.content ? info.content : '';
  if (!b64) {
    const blob = (await (await gh(cfg, `git/blobs/${sha}`)).json()) as { content: string };
    b64 = blob.content;
  }
  const text = fromBase64(b64);
  if (!text.trim()) return { sha, payload: null }; // boş dosya: üzerine yazılır
  let payload: Payload;
  try { payload = JSON.parse(text) as Payload; } catch { throw new Error('Repodaki data.json okunamadı (bozuk JSON).'); }
  if (payload.app !== 'cultura') throw new Error('Repodaki data.json bir Cultura dosyası değil. Bu repoyu yalnızca Cultura verisi için kullan.');
  if (payload.schemaVersion > SCHEMA_VERSION) throw new Error('Diğer cihazda uygulamanın daha yeni sürümü var. Bu cihazda uygulamayı kapatıp yeniden aç.');
  return { sha, payload };
}

async function pushRemote(cfg: SyncConfig, payload: Payload, sha?: string) {
  await gh(cfg, `contents/${FILE}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: `Cultura senkron ${payload.updatedAt}`,
      content: toBase64(JSON.stringify(payload)),
      ...(sha ? { sha } : {}),
    }),
  });
}

/* ---------- Durum ve tetikleme ---------- */

let state: SyncState = { status: 'off' };
const subs = new Set<(s: SyncState) => void>();
export const getSyncState = () => state;
export const subscribeSync = (fn: (s: SyncState) => void) => { subs.add(fn); return () => { subs.delete(fn); }; };
function setState(s: SyncState) { state = s; subs.forEach((f) => f(s)); }

export async function getConfig(): Promise<SyncConfig | null> {
  const v = (await db.local.get('sync'))?.value as SyncConfig | undefined;
  return v?.token && v?.repo ? v : null;
}
export async function setConfig(cfg: SyncConfig | null) {
  if (cfg) await db.local.put({ key: 'sync', value: cfg });
  else await db.local.delete('sync');
  setState({ status: cfg ? 'idle' : 'off' });
}

let running: Promise<void> | null = null;
let again = false;

export function syncNow(): Promise<void> {
  if (running) { again = true; return running; }
  running = (async () => {
    try {
      do { again = false; await syncOnce(); } while (again);
    } finally { running = null; }
  })();
  return running;
}

async function syncOnce(attempt = 0): Promise<void> {
  const cfg = await getConfig();
  if (!cfg) { setState({ status: 'off' }); return; }
  if (!navigator.onLine) { setState({ ...state, status: 'offline' }); return; }
  setState({ ...state, status: 'syncing' });
  try {
    const { sha, payload: remote } = await fetchRemote(cfg);
    const local = await readLocal();
    const merged = merge(local, remote);
    if (!samePayload(local, merged)) await writeLocal(local, merged);
    if (!samePayload(remote, merged)) await pushRemote(cfg, merged, sha);
    const at = new Date().toISOString();
    await db.local.put({ key: 'lastSync', value: at });
    setState({ status: 'ok', at });
  } catch (e) {
    if (e instanceof GitHubError && (e.status === 409 || e.status === 422) && attempt < 3) return syncOnce(attempt + 1);
    const offline = e instanceof TypeError; // ağ hatası
    setState({ status: offline ? 'offline' : 'error', at: state.at, error: offline ? undefined : (e as Error).message });
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
function scheduleSync(ms = 2500) {
  clearTimeout(timer);
  timer = setTimeout(() => { syncNow(); }, ms);
}

export async function startSync() {
  const last = (await db.local.get('lastSync'))?.value as string | undefined;
  setState(await getConfig() ? { status: 'idle', at: last } : { status: 'off' });
  onLocalChange(() => scheduleSync());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleSync(300); });
  window.addEventListener('online', () => scheduleSync(300));
  syncNow();
}

/** Ayarlar'dan ilk bağlanırken kullanılır: önce bağlantıyı dener. */
export async function connect(cfg: SyncConfig) {
  // Kopyalarken gelen boşluk, satır sonu ve görünmez karakterleri temizle
  const token = cfg.token.replace(/[\s\u200B-\u200D\uFEFF\u00A0]/g, '').replace(/^(Bearer|token)/i, '');
  if (!/^(github_pat_|ghp_)[A-Za-z0-9_]+$/.test(token))
    throw new Error(`Anahtar “github_pat_” ile başlamalı ve yalnızca harf, rakam ve “_” içermeli (girilen: ${token.slice(0, 11)}…, ${token.length} karakter). Anahtarı GitHub'dan yeniden kopyala.`);
  const clean = { token, repo: cfg.repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '') };
  if (!/^[\w.-]+\/[\w.-]+$/.test(clean.repo)) throw new Error('Repo “kullanıcı/repo-adı” biçiminde olmalı.');
  const res = await gh(clean, '');
  if (res.status === 404) throw new Error(`“${clean.repo}” bulunamadı ya da anahtar bu repoya erişemiyor.`);
  const info = (await res.json()) as { private: boolean };
  if (!info.private) throw new Error('Bu repo herkese açık. Kişisel verilerin için Private bir repo kullan.');
  await setConfig(clean);
  await syncNow();
  if (state.status === 'error') throw new Error(state.error);
}
