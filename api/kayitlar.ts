import { authorize, bearer, cors, json } from './_lib/common.js';
import { addSaved, readSaved } from './_lib/instagram.js';

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

/** Kaydet'te biriken gönderileri verir; uygulama bunları Öneriler'e katar. */
export async function GET(req: Request) {
  if (!(await authorize(req))) return json(req, { error: 'Yetkisiz. Uygulamada senkronun bağlı olması gerekiyor.' }, 401);
  try { return json(req, { posts: await readSaved(bearer(req)) }); } catch (e) {
    console.warn('kayitlar', (e as Error).message);
    return json(req, { error: 'Kaydet\'teki öneriler alınamadı.' }, 502);
  }
}

/** Cultura'ya eklenen gönderileri Kaydet'e iletir; oradaki işlev aynı bağlantıyı ikinci kez eklemez. */
export async function POST(req: Request) {
  if (!(await authorize(req))) return json(req, { error: 'Yetkisiz. Uygulamada senkronun bağlı olması gerekiyor.' }, 401);
  const { posts } = (await req.json().catch(() => ({}))) as { posts?: unknown };
  if (!Array.isArray(posts) || !posts.length || posts.length > 20) return json(req, { error: 'Geçersiz istek.' }, 400);
  try { await addSaved(bearer(req), posts); return json(req, { ok: true }); } catch (e) {
    console.warn('kayitlar', (e as Error).message);
    return json(req, { error: 'Kaydet\'e eklenemedi.' }, 502);
  }
}
