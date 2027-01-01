import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
vi.mock('@vercel/blob', () => ({
  put: async (p: string, b: string) => { store.set(p, b); },
  get: async (p: string) => (store.has(p) ? { statusCode: 200, stream: new Response(store.get(p)).body } : null),
  del: async (p: string) => { store.delete(p); },
}));
const bg: Promise<unknown>[] = [];
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { bg.push(p); } }));

const ID = '11111111-1111-4111-8111-111111111111';
const sse = (parts: [string, string?][], ms = 0) => new Response(new ReadableStream({
  async start(c) {
    for (const [text, finishReason] of parts) {
      if (ms) await new Promise((r) => setTimeout(r, ms));
      c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason }] })}\r\n\r\n`));
    }
    c.close();
  },
}));
let models: string[] = [];
let bodies: { generationConfig: { thinkingConfig?: unknown } }[] = [];
let answer: (model: string, n: number, signal: AbortSignal) => Response | Promise<Response>;

beforeEach(() => {
  store.clear(); bg.length = 0; models = []; bodies = [];
  vi.stubEnv('GEMINI_API_KEY', 'k'); vi.stubEnv('BLOB_READ_WRITE_TOKEN', 's');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => {
    if (u.includes('api.github.com')) return new Response('{}', { status: /iyi/.test(String((i?.headers as Record<string, string>).Authorization)) ? 200 : 404 });
    models.push(u.match(/models\/([^:]+)/)![1]); bodies.push(JSON.parse(String(i!.body)));
    return answer(models.at(-1)!, models.length, i!.signal!);
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const { GET, POST } = await import('../ask');
const { geminiStream } = await import('./ai');
const req = (body?: unknown, q = '', token = 'iyi') => new Request(`https://x/api/ask${q}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
const lines = async (r: Response) => (await r.text()).trim().split('\n').map((l) => JSON.parse(l));

it('cevabı parça parça akıtır, saklar ve istenince siler', async () => {
  answer = () => sse([['Mer'], ['haba', 'STOP']]);
  const r = await POST(req({ prompt: 'p', job: ID }));
  expect(await lines(r)).toEqual([{ start: true }, { t: 'Mer' }, { t: 'haba' }, { done: true, answer: 'Merhaba', model: 'gemini-3.8-flash' }]);
  expect(bodies[0].generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
  expect([...store.values()].join()).not.toContain('Merhaba'); // şifreli
  expect(await (await GET(req(undefined, `?job=${ID}`))).json()).toEqual({ answer: 'Merhaba', model: 'gemini-3.8-flash' });
  await POST(req({ forget: ID }));
  expect(await (await GET(req(undefined, `?job=${ID}`))).json()).toEqual({ waiting: true });
});
it('bağlantı kopsa da iş biter ve sonuç saklanır', async () => {
  answer = () => sse([['Bir '], ['iki', 'STOP']], 20);
  const r = await POST(req({ prompt: 'p', job: ID }));
  await r.body!.cancel();
  await Promise.all(bg);
  expect(await (await GET(req(undefined, `?job=${ID}`))).json()).toMatchObject({ answer: 'Bir iki' });
});
it('yetkisiz ya da hatalı kimlikle cevap okunmaz', async () => {
  expect((await GET(req(undefined, `?job=${ID}`, 'kotu'))).status).toBe(401);
  expect((await GET(req(undefined, '?job=../state'))).status).toBe(400);
  expect((await POST(req({ prompt: 'p', job: ID }, '', 'kotu'))).status).toBe(401);
});
it('takılan ve yarıda kalan modeli bırakıp sıradakine geçer', async () => {
  answer = (_m, n, signal) => (n === 1 ? new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('abort')))) : n === 2 ? sse([['yarım']]) : sse([['tam', 'STOP']]));
  const got: string[] = [];
  const r = await geminiStream('k', { system: '', prompt: 'p', models: ['a', 'b', 'c'], firstMs: 30 }, (t) => got.push(t), () => got.push('|'));
  expect(r).toEqual({ answer: 'tam', model: 'c' });
  expect(got).toEqual(['yarım', '|', 'tam']);
});
it('düşünme ayarını tanımayan modele ayarsız sorar; hepsi doluysa kotayı söyler', async () => {
  answer = (_m, n) => (n === 1 ? Response.json({ error: { message: 'Thinking level is not supported' } }, { status: 400 }) : sse([['ok', 'STOP']]));
  expect((await geminiStream('k', { system: '', prompt: 'p', models: ['a'] }, () => {}, () => {})).answer).toBe('ok');
  expect(bodies[1].generationConfig.thinkingConfig).toBeUndefined();
  answer = () => Response.json({}, { status: 429 });
  await expect(geminiStream('k', { system: '', prompt: 'p', models: ['a', 'b'] }, () => {}, () => {})).rejects.toThrow('kotası doldu');
});
it('arkada istenen iş hemen yanıt verir, cevabı görüntülerle hazırlayıp saklar', async () => {
  answer = () => Response.json({ candidates: [{ content: { parts: [{ text: 'hazır' }] } }] });
  const r = await POST(req({ prompt: 'p', job: ID, background: true, images: [{ mime: 'image/jpeg', data: 'AAAA' }] }));
  expect([r.status, await r.json()]).toEqual([202, { ok: true }]);
  await Promise.all(bg);
  expect(JSON.stringify(bodies[0])).toContain('AAAA');
  expect(await (await GET(req(undefined, `?job=${ID}`))).json()).toMatchObject({ answer: 'hazır' });
});
