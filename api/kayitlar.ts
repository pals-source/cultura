import { authorize, bearer, cors, json } from './_lib/common.js';
import { readSaved } from './_lib/instagram.js';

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
