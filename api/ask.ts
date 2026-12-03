import { authorize, cors, env, json } from './_lib/common.js';

const SYSTEM = 'Sen Türkçe konuşan, kitap, film, dizi ve genel kültür konusunda bilgili bir asistansın. ' +
  'Kullanıcının belirttiği spoiler sınırına kesinlikle uy. Bilmediğin olay örgüsü ayrıntılarını uydurma; emin değilsen açıkça söyle. ' +
  'Kısa, net ve düzenli cevap ver. Mümkünse kaynak belirt.';

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

export async function GET(req: Request) {
  return json(req, { ok: true, ai: !!env('GEMINI_API_KEY'), model: env('GEMINI_MODEL') || 'gemini-2.5-flash' });
}

export async function POST(req: Request) {
  if (!(await authorize(req))) return json(req, { error: 'Yetkisiz. Uygulamada senkronun bağlı olması gerekiyor.' }, 401);
  const key = env('GEMINI_API_KEY');
  if (!key) return json(req, { error: 'Sunucuda GEMINI_API_KEY tanımlı değil.' }, 500);
  const { prompt } = (await req.json().catch(() => ({}))) as { prompt?: string };
  if (!prompt || prompt.length > 20000) return json(req, { error: 'Soru boş ya da çok uzun.' }, 400);
  const model = env('GEMINI_MODEL') || 'gemini-2.5-flash';
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.4, maxOutputTokens: 2048 },
    }),
  });
  const j = (await r.json().catch(() => ({}))) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    error?: { message?: string; status?: string };
  };
  if (!r.ok) {
    const msg = r.status === 429 ? 'Günlük ücretsiz AI kotası doldu, yarın tekrar dene.' : `AI hatası: ${j.error?.message ?? r.status}`;
    return json(req, { error: msg }, r.status === 429 ? 429 : 502);
  }
  const text = (j.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('').trim();
  if (!text) return json(req, { error: 'AI boş cevap döndü (içerik filtresi olabilir).' }, 502);
  return json(req, { answer: text, model });
}
