import { aiKey, AiError, gemini, MODELS, type AiImage } from './_lib/ai.js';
import { authorize, cors, json } from './_lib/common.js';

const SYSTEM = 'Sen Türkçe konuşan, kitap, film, dizi ve genel kültür konusunda bilgili bir asistansın. ' +
  'Kullanıcının belirttiği spoiler sınırına kesinlikle uy. Bilmediğin olay örgüsü ayrıntılarını uydurma; emin değilsen açıkça söyle. ' +
  'Kısa, net ve düzenli cevap ver. Düz metin yaz, Markdown işareti kullanma. Mümkünse kaynak belirt.';

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

export async function GET(req: Request) {
  const ai = !!(await aiKey().catch(() => ''));
  return json(req, { ok: true, ai, model: ai ? MODELS()[0] : undefined });
}

export async function POST(req: Request) {
  if (!(await authorize(req))) return json(req, { error: 'Yetkisiz. Uygulamada senkronun bağlı olması gerekiyor.' }, 401);
  const { prompt, image, json: asJson } = (await req.json().catch(() => ({}))) as { prompt?: string; image?: AiImage; json?: boolean };
  if (!prompt || prompt.length > 20000) return json(req, { error: 'Soru boş ya da çok uzun.' }, 400);
  if (image && (!/^image\/(jpeg|png|webp)$/.test(image.mime) || typeof image.data !== 'string' || image.data.length > 4_000_000)) return json(req, { error: 'Görsel okunamadı ya da çok büyük.' }, 400);
  try {
    const key = await aiKey();
    if (!key) return json(req, { error: 'Yapay zekâ henüz açılmamış. Ayarlar → Yapay zekâ bölümünden ücretsiz anahtarını ekle.' }, 400);
    const { answer, model } = await gemini(key, { system: SYSTEM, prompt, image, json: asJson === true });
    return json(req, { answer, model });
  } catch (e) {
    return json(req, { error: (e as Error).message }, e instanceof AiError ? e.status : 500);
  }
}
