import { waitUntil } from '@vercel/functions';
import { aiKey, AiError, gemini, geminiStream, MODELS, VISION, type AiImage } from './_lib/ai.js';
import { authorize, cors, dropJob, json, readJob, validJob, writeJob, type JobResult } from './_lib/common.js';

const SYSTEM = 'Sen Türkçe konuşan, kitap, film, dizi ve genel kültür konusunda bilgili bir asistansın. ' +
  'Kullanıcının belirttiği spoiler sınırına kesinlikle uy. Bilmediğin olay örgüsü ayrıntılarını uydurma; emin değilsen açıkça söyle. ' +
  'Soru ayrıntı istiyorsa ayrıntılı, istemiyorsa kısa cevap ver; net ve düzenli yaz. Düz metin yaz, Markdown işareti kullanma. Mümkünse kaynak belirt.';

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

/** ?job=: yarıda kalmış bağlantının cevabını verir. */
export async function GET(req: Request) {
  const job = new URL(req.url).searchParams.get('job');
  if (job !== null) {
    if (!validJob(job)) return json(req, { error: 'Geçersiz istek.' }, 400);
    if (!(await authorize(req))) return json(req, { error: 'Yetkisiz. Uygulamada senkronun bağlı olması gerekiyor.' }, 401);
    try { return json(req, (await readJob(job)) ?? { waiting: true }); } catch { return json(req, { waiting: true }); }
  }
  const ai = !!(await aiKey().catch(() => ''));
  return json(req, { ok: true, ai, model: ai ? MODELS()[0] : undefined });
}

export async function POST(req: Request) {
  const keyP = aiKey().catch(() => '');
  if (!(await authorize(req))) return json(req, { error: 'Yetkisiz. Uygulamada senkronun bağlı olması gerekiyor.' }, 401);
  const { prompt, image, images = image ? [image] : [], job, forget, background } = (await req.json().catch(() => ({}))) as { prompt?: string; image?: AiImage; images?: AiImage[]; job?: string; forget?: string; background?: boolean };
  if (forget !== undefined) {
    if (!validJob(forget)) return json(req, { error: 'Geçersiz istek.' }, 400);
    await dropJob(forget).catch(() => {});
    return json(req, { ok: true });
  }
  if (!prompt || prompt.length > 80000) return json(req, { error: 'Soru boş ya da çok uzun.' }, 400);
  if (!Array.isArray(images) || images.length > 10 || images.some((i) => !/^image\/(jpeg|png|webp)$/.test(i?.mime) || typeof i.data !== 'string') || images.reduce((n, i) => n + i.data.length, 0) > 4_200_000) return json(req, { error: 'Görsel okunamadı ya da çok büyük.' }, 400);
  try {
    const key = await keyP;
    if (!key) return json(req, { error: 'Yapay zekâ henüz açılmamış. Ayarlar → Yapay zekâ bölümünden ücretsiz anahtarını ekle.' }, 400);
    if (background && validJob(job)) return later(req, key, prompt, images, job);
    if (validJob(job)) return stream(req, key, prompt, job);
    const { answer, model } = await gemini(key, { system: SYSTEM, prompt, images, models: images.length ? VISION() : undefined });
    return json(req, { answer, model });
  } catch (e) {
    return json(req, { error: (e as Error).message }, e instanceof AiError ? e.status : 500);
  }
}

/** İşi alır almaz yanıt verir; cevap arkada hazırlanıp saklanır ve ?job= ile alınır. */
function later(req: Request, key: string, prompt: string, images: AiImage[], job: string) {
  waitUntil((async () => {
    let r: JobResult;
    try { const a = await gemini(key, { system: SYSTEM, prompt, images, models: images.length ? VISION() : undefined }); r = { answer: a.answer, model: a.model }; } catch (e) { r = { error: (e as Error).message }; }
    await writeJob(job, r).catch((e) => console.error('job', (e as Error).message));
  })());
  return json(req, { ok: true }, 202);
}

/** Cevabı satır satır JSON olarak akıtır. Telefon bağlantıyı koparsa da iş sürer ve sonuç saklanır. */
function stream(req: Request, key: string, prompt: string, job: string) {
  const enc = new TextEncoder();
  let out: ReadableStreamDefaultController<Uint8Array> | null = null;
  const send = (x: unknown) => { try { out?.enqueue(enc.encode(JSON.stringify(x) + '\n')); } catch { out = null; } };
  const body = new ReadableStream<Uint8Array>({ start(c) { out = c; }, cancel() { out = null; } });
  const run = async () => {
    send({ start: true });
    let r: JobResult;
    try { r = await geminiStream(key, { system: SYSTEM, prompt }, (t) => send({ t }), () => send({ reset: true })); } catch (e) { r = { error: (e as Error).message }; }
    await writeJob(job, r).catch((e) => console.error('job', (e as Error).message));
    send(r.error ? { error: r.error } : { done: true, answer: r.answer, model: r.model });
    try { out?.close(); } catch { /* bağlantı kopmuş */ }
  };
  waitUntil(run());
  return new Response(body, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform', ...cors(req) } });
}
