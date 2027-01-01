import { authorize, cors, env, json, readState, seal, unseal, writeState } from './_lib/common.js';

/* TMDB'ye aracı: anahtar bir cihazdan girilince hepsinde film ve dizi aranabilir. Anahtar hiçbir cihaza geri gönderilmez. */

const PATHS = /^(search\/(movie|tv)|find\/tt\d{5,10}|trending\/all\/week|(movie|tv)\/\d+(\/(watch\/providers|credits|aggregate_credits|season\/\d+))?)$/;
const PARAMS = ['query', 'language', 'include_adult', 'append_to_response', 'include_image_language', 'external_source'];

let cached: { key: string; at: number } | undefined;
async function tmdbKey() {
  if (cached?.key && Date.now() - cached.at < 300_000) return cached.key;
  const key = env('TMDB_TOKEN') || unseal((await readState()).tmdbKey);
  cached = { key, at: Date.now() };
  return key;
}
function ask(key: string, path: string, q = new URLSearchParams()) {
  const v4 = key.startsWith('ey');
  if (!v4) q.set('api_key', key);
  return fetch(`https://api.themoviedb.org/3/${path}?${q}`, { headers: { accept: 'application/json', ...(v4 ? { Authorization: `Bearer ${key}` } : {}) }, signal: AbortSignal.timeout(10_000) });
}

const DENIED = { error: 'Yetkisiz. Uygulamada senkronun bağlı olması gerekiyor.' };

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

/** ?path=search/tv&query=… TMDB yanıtını aynen verir; path yoksa anahtar var mı onu söyler. */
export async function GET(req: Request) {
  if (!(await authorize(req))) return json(req, DENIED, 401);
  const url = new URL(req.url, 'http://x');
  const path = url.searchParams.get('path');
  const key = await tmdbKey();
  if (!path) return json(req, { ready: !!key });
  if (!PATHS.test(path)) return json(req, { error: 'Geçersiz istek.' }, 400);
  if (!key) return json(req, { error: 'TMDB anahtarı yok.', missing: true }, 404);
  const q = new URLSearchParams();
  for (const p of PARAMS) { const v = url.searchParams.get(p); if (v) q.set(p, v.slice(0, 300)); }
  try {
    const r = await ask(key, path, q);
    if (r.status === 401) { cached = undefined; return json(req, { error: 'TMDB anahtarı geçersiz.', missing: true }, 404); }
    if (!r.ok) return json(req, { error: `TMDB hatası (${r.status}).` }, 502);
    return json(req, await r.json());
  } catch { return json(req, { error: 'TMDB yanıt vermedi. Biraz sonra yeniden dene.' }, 502); }
}

/** { key } dener ve şifreli saklar; { key: null } siler. */
export async function POST(req: Request) {
  if (!(await authorize(req))) return json(req, DENIED, 401);
  const { key } = (await req.json().catch(() => ({}))) as { key?: string | null };
  const clean = typeof key === 'string' ? key.trim() : key;
  if (clean !== null && (!clean || clean.length > 600 || /\s/.test(clean))) return json(req, { error: 'Bu bir TMDB anahtarına benzemiyor.' }, 400);
  try {
    if (clean && !(await ask(clean, 'configuration')).ok) return json(req, { error: 'TMDB anahtarı geçersiz.' }, 400);
    const state = await readState();
    if (clean) state.tmdbKey = seal(clean); else delete state.tmdbKey;
    await writeState(state);
    cached = undefined;
    return json(req, { ok: true });
  } catch (e) { return json(req, { error: (e as Error).message }, 500); }
}
