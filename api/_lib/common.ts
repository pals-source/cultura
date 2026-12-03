import { createECDH, createHash } from 'node:crypto';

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
export async function authorize(req: Request): Promise<boolean> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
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

/* VAPID anahtarları ayrı ayar gerektirmesin diye gizli bir değerden türetilir. */
const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function vapidKeys() {
  const secret = env('VAPID_SECRET') || env('DATA_TOKEN') || env('GEMINI_API_KEY');
  if (!secret) throw new Error('Sunucuda DATA_TOKEN tanımlı değil.');
  const priv = createHash('sha256').update('cultura-vapid:' + secret).digest();
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(priv);
  return { publicKey: b64url(ecdh.getPublicKey()), privateKey: b64url(priv) };
}

/* GitHub veri reposu (sunucu anahtarıyla) */
export async function readRepoFile<T>(path: string): Promise<{ sha?: string; data: T | null }> {
  const r = await fetch(`https://api.github.com/repos/${dataRepo()}/contents/${path}`, {
    headers: { Authorization: `Bearer ${env('DATA_TOKEN')}`, Accept: 'application/vnd.github+json', 'User-Agent': 'cultura-api' },
  });
  if (r.status === 404) return { data: null };
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  const meta = (await r.json()) as { sha: string; content?: string };
  let b64 = meta.content ?? '';
  if (!b64) {
    const blob = await fetch(`https://api.github.com/repos/${dataRepo()}/git/blobs/${meta.sha}`, {
      headers: { Authorization: `Bearer ${env('DATA_TOKEN')}`, Accept: 'application/vnd.github+json', 'User-Agent': 'cultura-api' },
    });
    b64 = ((await blob.json()) as { content: string }).content;
  }
  const text = Buffer.from(b64.replace(/\s/g, ''), 'base64').toString('utf8');
  return { sha: meta.sha, data: text.trim() ? (JSON.parse(text) as T) : null };
}

export async function writeRepoFile(path: string, data: unknown, sha: string | undefined, message: string) {
  const r = await fetch(`https://api.github.com/repos/${dataRepo()}/contents/${path}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${env('DATA_TOKEN')}`, Accept: 'application/vnd.github+json', 'User-Agent': 'cultura-api', 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, content: Buffer.from(JSON.stringify(data, null, 1)).toString('base64'), ...(sha ? { sha } : {}) }),
  });
  if (!r.ok) throw new Error(`GitHub yazma ${r.status}`);
}
