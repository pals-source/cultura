import { authorize, bearer, cors, json } from './_lib/common.js';
import { follows, FollowError } from './_lib/instagram.js';

const ACTIONS = ['takip', 'takipEkle', 'takipCik', 'takipGizle', 'takipAra'];

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

/** Kaydet'teki takip listesi: kanallar, yeni bölümler, ekleme ve çıkarma. */
export async function POST(req: Request) {
  if (!(await authorize(req))) return json(req, { error: 'Yetkisiz. Uygulamada senkronun bağlı olması gerekiyor.' }, 401);
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!ACTIONS.includes(String(b.action))) return json(req, { error: 'Geçersiz istek.' }, 400);
  const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, 1000) : undefined);
  try {
    return json(req, await follows(bearer(req), { action: b.action, force: b.force === true, url: text(b.url), id: text(b.id), q: text(b.q) }));
  } catch (e) {
    console.warn('takip', (e as Error).message);
    return json(req, { error: e instanceof FollowError ? e.message : 'Takip listesine ulaşılamadı. Biraz sonra yeniden dene.' }, 502);
  }
}
