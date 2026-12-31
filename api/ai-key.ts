import { AiError, gemini } from './_lib/ai.js';
import { authorize, cors, json, readState, seal, writeState } from './_lib/common.js';

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

/** { key } dener ve şifreli saklar; { key: null } siler. Tek cihazdan girmek hepsine yeter. */
export async function POST(req: Request) {
  if (!(await authorize(req))) return json(req, { error: 'Yetkisiz. Uygulamada senkronun bağlı olması gerekiyor.' }, 401);
  const { key } = (await req.json().catch(() => ({}))) as { key?: string | null };
  try {
    const clean = key?.trim();
    if (clean) {
      if (clean.length > 200 || /\s/.test(clean)) return json(req, { error: 'Bu bir Gemini anahtarına benzemiyor.' }, 400);
      try { await gemini(clean, { system: 'Kısa cevap ver.', prompt: 'Merhaba de.' }); }
      catch (e) { if (!(e instanceof AiError && e.status === 429)) throw e; } // kotası dolu anahtar yine de geçerlidir
    }
    const state = await readState();
    if (clean) state.geminiKey = seal(clean); else delete state.geminiKey;
    await writeState(state);
    return json(req, { ok: true });
  } catch (e) {
    return json(req, { error: (e as Error).message }, e instanceof AiError ? e.status : 500);
  }
}
