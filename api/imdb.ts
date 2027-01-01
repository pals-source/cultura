import { authorize, cors, json } from './_lib/common.js';
import { getRatings } from './_lib/imdb.js';

/* Film ve dizilerin IMDb puanı. */

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

/** ?ids=tt0903747,tt1375666 → { ratings: { tt0903747: [puan, oy sayısı] } }. Puanı olmayan yanıtta yer almaz. */
export async function GET(req: Request) {
  if (!(await authorize(req))) return json(req, { error: 'Yetkisiz. Uygulamada senkronun bağlı olması gerekiyor.' }, 401);
  const ids = [...new Set((new URL(req.url, 'http://x').searchParams.get('ids') ?? '').split(','))];
  if (ids.length > 50 || !ids.every((i) => /^tt\d{5,10}$/.test(i))) return json(req, { error: 'Geçersiz istek.' }, 400);
  try { return json(req, { ratings: await getRatings(ids) }); }
  catch { return json(req, { error: 'IMDb puanları şu an alınamıyor.' }, 502); }
}
