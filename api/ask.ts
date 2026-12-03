import { authorize, cors, env, json } from './_lib/common.js';

const SYSTEM = 'Sen Türkçe konuşan, kitap, film, dizi ve genel kültür konusunda bilgili bir asistansın. ' +
  'Kullanıcının belirttiği spoiler sınırına kesinlikle uy. Bilmediğin olay örgüsü ayrıntılarını uydurma; emin değilsen açıkça söyle. ' +
  'Kısa, net ve düzenli cevap ver. Mümkünse kaynak belirt.';

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

const gatewayModel = () => env('AI_MODEL') || 'google/gemini-2.5-flash';
const useGemini = () => !!env('GEMINI_API_KEY');
const onVercel = () => !!env('VERCEL');

export async function GET(req: Request) {
  return json(req, { ok: true, ai: useGemini() || onVercel(), model: useGemini() ? env('GEMINI_MODEL') || 'gemini-2.5-flash' : gatewayModel() });
}

export async function POST(req: Request) {
  if (!(await authorize(req))) return json(req, { error: 'Yetkisiz. Uygulamada senkronun bağlı olması gerekiyor.' }, 401);
  const { prompt } = (await req.json().catch(() => ({}))) as { prompt?: string };
  if (!prompt || prompt.length > 20000) return json(req, { error: 'Soru boş ya da çok uzun.' }, 400);
  return useGemini() ? askGemini(req, prompt) : askGateway(req, prompt);
}

/** Vercel AI Gateway: Vercel'in verdiği kimlik (OIDC) ile çalışır, anahtar gerekmez. */
async function askGateway(req: Request, prompt: string) {
  const token = req.headers.get('x-vercel-oidc-token') || env('VERCEL_OIDC_TOKEN') || env('AI_GATEWAY_API_KEY');
  if (!token) return json(req, { error: 'Sunucuda AI kimliği bulunamadı.' }, 500);
  const model = gatewayModel();
  const r = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, temperature: 0.4, max_tokens: 2048,
      messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }],
    }),
  });
  const j = (await r.json().catch(() => ({}))) as { choices?: { message?: { content?: string } }[]; error?: { message?: string } | string };
  if (!r.ok) {
    const m = typeof j.error === 'string' ? j.error : j.error?.message;
    const msg = r.status === 402 || r.status === 429 ? 'Bu ayın ücretsiz AI kredisi ya da hız sınırı doldu, daha sonra tekrar dene.' : `AI hatası: ${m ?? r.status}`;
    return json(req, { error: msg }, r.status === 429 || r.status === 402 ? 429 : 502);
  }
  const text = (j.choices?.[0]?.message?.content ?? '').trim();
  if (!text) return json(req, { error: 'AI boş cevap döndü.' }, 502);
  return json(req, { answer: text, model });
}

async function askGemini(req: Request, prompt: string) {
  const key = env('GEMINI_API_KEY');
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
