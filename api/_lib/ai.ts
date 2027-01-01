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

/** Görüntüdeki yazıyı okumak için hızlı ve günlük hakkı yüksek model yeter; öteki modeller yedektir. */
export const VISION = () => [...new Set(['gemini-3.5-flash-lite', ...MODELS()])];

interface GeminiRes {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[] } }[];
  error?: { message?: string; status?: string };
}
export interface AiAnswer { answer: string; model: string; sources: { title: string; url: string }[] }

export async function gemini(key: string, o: { system: string; prompt: string; images?: AiImage[]; search?: boolean; models?: string[] }): Promise<AiAnswer> {
  let last = new AiError('AI cevap veremedi.');
  for (const model of o.models ?? MODELS()) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', signal: AbortSignal.timeout(o.search ? 90000 : 45000),
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: o.system }] },
        contents: [{ role: 'user', parts: [...(o.images ?? []).map((i) => ({ inlineData: { mimeType: i.mime, data: i.data } })), { text: o.prompt }] }],
        // Düşünme payı da bu sınırdan yenir; düşük tutulursa cevap yarıda kesilir
        generationConfig: { temperature: 0.4, maxOutputTokens: 16384 },
        ...(o.search ? { tools: [{ google_search: {} }] } : {}),
      }),
    }).catch(() => null);
    if (!r) { last = new AiError('AI zamanında cevap vermedi. Biraz sonra yeniden dene.', 504); continue; }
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

/** Düşünme payı cevabı geciktirir; kaynak metin soruyla geldiği için düşük tutulur. 2.5 bu ayarı başka adla alır. */
const thinking = (model: string) => (/2\.5/.test(model) ? { thinkingBudget: 0 } : { thinkingLevel: 'low' });

export interface StreamOptions { system: string; prompt: string; models?: string[]; firstMs?: number; stallMs?: number; totalMs?: number }

/** Cevabı yazıldıkça verir. Cevap vermeye başlamayan ya da yarıda duran model bırakılıp sıradakine geçilir; onReset o ana kadarkini siler. */
export async function geminiStream(key: string, o: StreamOptions, onText: (t: string) => void, onReset: () => void): Promise<{ answer: string; model: string }> {
  const { firstMs = 15000, stallMs = 20000, totalMs = 110000 } = o;
  const end = Date.now() + totalMs;
  let last = new AiError('AI cevap veremedi.');
  const queue = (o.models ?? MODELS()).map((model) => ({ model, think: true }));
  for (let step = queue.shift(); step; step = queue.shift()) {
    const { model, think } = step;
    const left = end - Date.now();
    if (left < 3000) break;
    const stop = new AbortController();
    let timer = setTimeout(() => stop.abort(), Math.min(firstMs, left));
    let answer = '';
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`, {
        method: 'POST', signal: stop.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: o.system }] },
          contents: [{ role: 'user', parts: [{ text: o.prompt }] }],
          generationConfig: { temperature: 0.4, maxOutputTokens: 16384, ...(think ? { thinkingConfig: thinking(model) } : {}) },
        }),
      });
      if (!r.ok || !r.body) {
        const msg = ((await r.json().catch(() => ({}))) as GeminiRes).error?.message ?? String(r.status);
        if (r.status === 400 && think && /think/i.test(msg)) { queue.unshift({ model, think: false }); continue; }
        if (r.status === 401 || r.status === 403 || (r.status === 400 && /api key/i.test(msg))) throw new AiError('Gemini anahtarı geçersiz. Ayarlar → Yapay zekâ bölümünden yeniden gir.', 400);
        last = r.status === 429 ? new AiError('Günlük ücretsiz AI kotası doldu, yarın tekrar dene.', 429) : new AiError(`AI hatası: ${msg}`);
        if (![404, 429, 500, 503].includes(r.status)) throw last;
        continue;
      }
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '', finished = false;
      const line = (l: string) => {
        if (!l.startsWith('data:')) return;
        const c = (JSON.parse(l.slice(5)) as GeminiRes & { candidates?: { finishReason?: string }[] }).candidates?.[0];
        const t = (c?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
        if (c?.finishReason) finished = true;
        if (!t) return;
        answer += t;
        onText(t);
      };
      for (;;) {
        const { value, done } = await reader.read();
        buf += done ? dec.decode() + '\n' : dec.decode(value, { stream: true });
        const lines = buf.split(/\r?\n/);
        buf = lines.pop()!;
        const before = answer.length;
        lines.forEach(line);
        if (done) break;
        if (answer.length > before) { clearTimeout(timer); timer = setTimeout(() => stop.abort(), Math.min(stallMs, Math.max(1, end - Date.now()))); }
      }
      if (answer.trim() && finished) return { answer: answer.trim(), model };
      last = new AiError('AI cevabı yarıda kaldı.');
    } catch (e) {
      if (e instanceof AiError) throw e;
      last = new AiError('AI zamanında cevap vermedi. Biraz sonra yeniden dene.', 504);
    } finally { clearTimeout(timer); stop.abort(); }
    console.warn('ai', model, last.message);
    if (answer) onReset();
  }
  throw last;
}

/** Uzun videoyu parça parça inceleyebilen modeller. */
const AGENTIC = /gemini-(3\.8-flash|3\.6-flash|3\.5-flash-lite)/;

export type MediaPart = { inlineData: { mimeType: string; data: string } } | { fileData: { fileUri: string; mimeType: string } };

/** Videoyu Gemini'ye yükler ve işlenmesini bekler. Google yüklenen dosyayı 48 saat sonra siler. */
export async function uploadMedia(key: string, data: Uint8Array<ArrayBuffer>, mime: string): Promise<MediaPart> {
  const api = 'https://generativelanguage.googleapis.com';
  const start = await fetch(`${api}/upload/v1beta/files`, {
    method: 'POST', signal: AbortSignal.timeout(20000), body: JSON.stringify({ file: { display_name: 'cultura' } }),
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json', 'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start', 'X-Goog-Upload-Header-Content-Length': String(data.length), 'X-Goog-Upload-Header-Content-Type': mime },
  });
  const to = start.headers.get('x-goog-upload-url');
  if (!to) throw new Error(`yükleme ${start.status}`);
  const up = await fetch(to, { method: 'POST', signal: AbortSignal.timeout(60000), headers: { 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' }, body: data });
  let f = ((await up.json()) as { file?: { name: string; uri: string; state: string } }).file;
  for (let i = 0; i < 30 && f?.state === 'PROCESSING'; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    f = (await (await fetch(`${api}/v1beta/${f.name}`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(15000) })).json()) as typeof f;
  }
  if (f?.state !== 'ACTIVE') throw new Error('video işlenemedi');
  return { fileData: { fileUri: f.uri, mimeType: mime } };
}

/** Herkese açık YouTube videosunu ya da verilen görsel ve videoları inceletir. Ücretsiz katmanda günde 8 saat video sınırı var.
    Saniyede yaklaşık 70 birim harcar; video dakikalık sınıra sığmazsa parça parça inceleme denenir. */
export async function geminiVideo(key: string, o: { system: string; prompt: string; url?: string; media?: MediaPart[]; models?: string[]; stepMs?: number; totalMs?: number }): Promise<{ answer: string; model: string }> {
  const { stepMs = 130000, totalMs = 270000 } = o;
  const end = Date.now() + totalMs;
  let last = new AiError('Video incelenemedi.');
  const queue = (o.models ?? MODELS()).map((model) => ({ model, parts: false }));
  for (let step = queue.shift(); step; step = queue.shift()) {
    const { model, parts } = step;
    const left = end - Date.now();
    if (left < 5000) break;
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', signal: AbortSignal.timeout(Math.min(stepMs, left)),
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: o.system }] },
        contents: [{ role: 'user', parts: [...(o.url ? [{ fileData: { fileUri: o.url }, ...(parts ? { mediaProcessing: 'AGENTIC' } : { videoMetadata: { fps: 0.5 } }) }] : o.media ?? []), { text: o.prompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 16384, ...(o.url ? { mediaResolution: 'MEDIA_RESOLUTION_LOW' } : {}), responseMimeType: 'application/json' },
      }),
    }).catch(() => null);
    const body = await r?.text().catch(() => null);
    if (!r || body == null) { last = new AiError('Videonun incelenmesi çok uzun sürdü. Biraz sonra yeniden dene.', 504); console.warn('video', model, 'süre'); continue; }
    let j: GeminiRes = {};
    try { j = JSON.parse(body) as GeminiRes; } catch { /* aşağıda hata sayılır */ }
    if (r.ok) {
      const answer = (j.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('').trim();
      if (answer) return { answer, model };
      last = new AiError('AI bu video için cevap vermedi.');
      continue;
    }
    const msg = j.error?.message ?? String(r.status);
    console.warn('video', model, r.status, msg.slice(0, 200));
    if (r.status === 401 || /api key/i.test(msg)) throw new AiError('Gemini anahtarı geçersiz. Ayarlar → Yapay zekâ bölümünden yeniden gir.', 400);
    const tooLong = (r.status === 429 && /input_token|token_count/i.test(body)) || (r.status === 400 && /token/i.test(msg));
    if (tooLong) {
      last = new AiError('Bu video ücretsiz sınır için çok uzun. Daha kısa bir video dene ya da açıklamasındaki listeyi yapıştır.', 413);
      if (o.url && !parts && AGENTIC.test(model)) queue.unshift({ model, parts: true });
      continue;
    }
    if (r.status === 429) { last = new AiError('Ücretsiz AI kotası doldu. Biraz sonra ya da yarın yeniden dene.', 429); continue; }
    if (r.status === 400 && parts) continue; // parça parça incelemeyi tanımıyor
    last = r.status === 400 || r.status === 403
      ? new AiError('Video açılamadı. Gizli, liste dışı ya da yaş sınırlı olabilir; açıklamasını yapıştırmayı dene.', 422)
      : new AiError(`AI hatası: ${msg}`);
    if (![404, 500, 503].includes(r.status)) break;
  }
  throw last;
}
