import { createCipheriv, createDecipheriv, createECDH, createHash, randomBytes } from 'node:crypto';
import { del, get, put } from '@vercel/blob';

export const ALLOWED_ORIGINS = ['https://pals-source.github.io', 'http://localhost:4173', 'http://localhost:5173'];

export function cors(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const allow = ALLOWED_ORIGINS.includes(origin) || origin.endsWith('.vercel.app') ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    Vary: 'Origin',
  };
}

export const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors(req) } });

export const env = (k: string) => process.env[k] ?? '';
export const dataRepo = () => env('DATA_REPO') || 'pals-source/cultura-data';

/* Yetki: istek, veri reposuna erişebilen bir GitHub anahtarı taşımalı (uygulamadaki senkron anahtarı). */
const okTokens = new Map<string, number>();
export const bearer = (req: Request) => (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
export async function authorize(req: Request): Promise<boolean> {
  const token = bearer(req);
  if (!token) return false;
  const h = createHash('sha256').update(token).digest('hex');
  const hit = okTokens.get(h);
  if (hit && Date.now() - hit < 3600_000) return true;
  const r = await fetch(`https://api.github.com/repos/${dataRepo()}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'cultura-api' },
  });
  if (!r.ok) return false;
  okTokens.set(h, Date.now());
  return true;
}

/* Ayrı ayar gerekmesin diye sunucuya özel gizli değerden (Blob anahtarı) türetilir. */
export function serverSecret() {
  const s = env('CULTURA_SECRET') || env('BLOB_READ_WRITE_TOKEN') || env('DATA_TOKEN');
  if (!s) throw new Error('Sunucuda depolama (Blob) bağlı değil.');
  return s;
}
const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function vapidKeys() {
  const priv = createHash('sha256').update('cultura-vapid:' + serverSecret()).digest();
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(priv);
  return { publicKey: b64url(ecdh.getPublicKey()), privateKey: b64url(priv) };
}

/* GitHub veri reposu (sunucu anahtarıyla) */
export async function readRepoFile<T>(path: string, token = env('DATA_TOKEN')): Promise<{ sha?: string; data: T | null }> {
  const r = await fetch(`https://api.github.com/repos/${dataRepo()}/contents/${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'cultura-api' },
  });
  if (r.status === 404) return { data: null };
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  const meta = (await r.json()) as { sha: string; content?: string };
  let b64 = meta.content ?? '';
  if (!b64) {
    const blob = await fetch(`https://api.github.com/repos/${dataRepo()}/git/blobs/${meta.sha}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'cultura-api' },
    });
    b64 = ((await blob.json()) as { content: string }).content;
  }
  const text = Buffer.from(b64.replace(/\s/g, ''), 'base64').toString('utf8');
  return { sha: meta.sha, data: text.trim() ? (JSON.parse(text) as T) : null };
}

export async function writeRepoFile(path: string, data: unknown, sha: string | undefined, message: string, token = env('DATA_TOKEN')) {
  const r = await fetch(`https://api.github.com/repos/${dataRepo()}/contents/${path}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'cultura-api', 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, content: Buffer.from(JSON.stringify(data, null, 1)).toString('base64'), ...(sha ? { sha } : {}) }),
  });
  if (!r.ok) throw new Error(`GitHub yazma ${r.status}`);
}

/* Sunucu durumu: özel Blob deposunda tek dosya. Anahtarlar sunucu sırrıyla şifreli saklanır. */
export interface StoredSub { deviceId: string; name?: string; subscription: { endpoint: string; keys?: Record<string, string> }; at: string }
export interface ServerState { subs: StoredSub[]; dataToken?: string; tmdbKey?: string; geminiKey?: string; trends?: { at: string; groups: unknown[] }; digestSent?: string }
const STATE = 'cultura/state.json';

export async function readState(): Promise<ServerState> {
  try {
    const r = await get(STATE, { access: 'private', useCache: false });
    if (!r || r.statusCode !== 200) return { subs: [] };
    const s = JSON.parse(await new Response(r.stream).text()) as ServerState;
    return { ...s, subs: s.subs ?? [] };
  } catch { return { subs: [] }; }
}
export async function writeState(s: ServerState) {
  await put(STATE, JSON.stringify(s), { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json' });
}

const aesKey = () => createHash('sha256').update('cultura-enc:' + serverSecret()).digest();
export function seal(text: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', aesKey(), iv);
  const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}
export function unseal(box?: string) {
  if (!box) return '';
  try {
    const [iv, tag, enc] = box.split('.').map((x) => Buffer.from(x, 'base64'));
    const d = createDecipheriv('aes-256-gcm', aesKey(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
  } catch { return ''; }
}

/* Hazırlanan cevaplar: uygulama kapanırsa geri dönünce buradan alınır, alınınca silinir. Şifreli durur. */
export interface JobResult { answer?: string; model?: string; error?: string; cover?: { mime: string; data: string }; coverUrl?: string; channel?: string; minutes?: number }
export const validJob = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id);
const jobPath = (id: string) => `cultura/jobs/${id}.txt`;
export async function writeJob(id: string, r: JobResult) {
  await put(jobPath(id), seal(JSON.stringify(r)), { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'text/plain' });
}
export async function readJob(id: string): Promise<JobResult | null> {
  const r = await get(jobPath(id), { access: 'private', useCache: false });
  if (!r || r.statusCode !== 200) return null;
  return JSON.parse(unseal(await new Response(r.stream).text()) || 'null') as JobResult | null;
}
export const dropJob = (id: string) => del(jobPath(id));
