import { env, readState, unseal } from './common.js';

/* Google Gemini (ücretsiz katman). Anahtar ortam değişkeninden ya da uygulamadan gelip şifreli saklanan değerden okunur. */

export interface AiImage { mime: string; data: string }
export class AiError extends Error { constructor(message: string, public status = 502) { super(message); } }

export async function aiKey(): Promise<string> {
  return env('GEMINI_API_KEY') || unseal((await readState()).geminiKey);
}

/** Flash modellerinin ücretsiz günlük hakkı az (20), lite olanlarınki yüksek (500). 2.5 yeni anahtarlara kapalı olabilir.
    Biri kaldırılmış ya da kotası dolmuşsa sıradakini dener. */
export const MODELS = () => [...new Set([env('GEMINI_MODEL'), 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'].filter(Boolean))];

interface GeminiRes {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[] } }[];
  error?: { message?: string; status?: string };
}
export interface AiAnswer { answer: string; model: string; sources: { title: string; url: string }[] }

export async function gemini(key: string, o: { system: string; prompt: string; image?: AiImage; search?: boolean; models?: string[] }): Promise<AiAnswer> {
  let last = new AiError('AI cevap veremedi.');
  for (const model of o.models ?? MODELS()) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: o.system }] },
        contents: [{ role: 'user', parts: [...(o.image ? [{ inlineData: { mimeType: o.image.mime, data: o.image.data } }] : []), { text: o.prompt }] }],
        // Düşünme payı da bu sınırdan yenir; düşük tutulursa cevap yarıda kesilir
        generationConfig: { temperature: 0.4, maxOutputTokens: 16384 },
        ...(o.search ? { tools: [{ google_search: {} }] } : {}),
      }),
    });
    const j = (await r.json().catch(() => ({}))) as GeminiRes;
    if (r.ok) {
      const c = j.candidates?.[0];
      const answer = (c?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('').trim();
      if (!answer) { last = new AiError('AI boş cevap döndü (içerik filtresi olabilir).'); continue; }
      const sources = (c?.groundingMetadata?.groundingChunks ?? []).flatMap((g) => (g.web?.uri ? [{ title: g.web.title ?? 'Kaynak', url: g.web.uri }] : []));
      return { answer, model, sources };
    }
    if (r.status === 401 || r.status === 403 || (r.status === 400 && /api key/i.test(j.error?.message ?? ''))) throw new AiError('Gemini anahtarı geçersiz. Ayarlar → Yapay zekâ bölümünden yeniden gir.', 400);
    last = r.status === 429 ? new AiError('Günlük ücretsiz AI kotası doldu, yarın tekrar dene.', 429) : new AiError(`AI hatası: ${j.error?.message ?? r.status}`);
    if (![404, 429, 500, 503].includes(r.status)) break;
  }
  throw last;
}
