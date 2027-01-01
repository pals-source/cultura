import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ ok: true, state: {} as { tmdbKey?: string } }));
vi.mock('./common.js', () => ({
  authorize: async () => h.ok, cors: () => ({}), env: () => '',
  json: (_: Request, b: unknown, status = 200) => new Response(JSON.stringify(b), { status }),
  readState: async () => h.state, writeState: async (s: typeof h.state) => { h.state = s; }, seal: (s: string) => `#${s}`, unseal: (s?: string) => s?.slice(1) ?? '',
}));
const load = async () => { vi.resetModules(); return import('../tmdb.js'); };
const get = async (q: string) => (await load()).GET(new Request(`http://x/api/tmdb${q}`));
const post = async (key: unknown) => (await load()).POST(new Request('http://x/api/tmdb', { method: 'POST', body: JSON.stringify({ key }) }));
const net = vi.fn();
beforeEach(() => { h.ok = true; h.state = { tmdbKey: '#abc' }; net.mockReset().mockImplementation(async () => new Response('{"results":[1]}')); vi.stubGlobal('fetch', net); });
afterEach(() => vi.unstubAllGlobals());

it('aramayı saklı anahtarla iletir, bilinmeyen parametreyi atar', async () => {
  const r = await get('?path=search/tv&query=yeralt%C4%B1&api_key=kotu');
  expect(await r.json()).toEqual({ results: [1] });
  expect(net.mock.calls[0][0]).toBe('https://api.themoviedb.org/3/search/tv?query=yeralt%C4%B1&api_key=abc');
});
it('yetkisiz istekte ve izinli olmayan yolda TMDB\'ye gitmez', async () => {
  expect((await get('?path=account')).status).toBe(400);
  expect((await get('?path=movie/1/../../account')).status).toBe(400);
  h.ok = false;
  expect((await get('?path=search/tv')).status).toBe(401);
  expect((await post('x')).status).toBe(401);
  expect(net).not.toHaveBeenCalled();
});
it('anahtar yoksa ya da geçersizse bunu söyler', async () => {
  net.mockImplementation(async () => new Response('{}', { status: 401 }));
  expect(await (await get('?path=find/tt3921314')).json()).toMatchObject({ missing: true });
  h.state = {};
  expect(await (await get('')).json()).toEqual({ ready: false });
});
it('geçersiz anahtarı saklamaz, geçerliyi şifreler, null siler', async () => {
  net.mockImplementationOnce(async () => new Response('{}', { status: 401 }));
  expect((await post('bad')).status).toBe(400);
  expect(h.state.tmdbKey).toBe('#abc');
  await post(' yeni ');
  expect(h.state.tmdbKey).toBe('#yeni');
  expect((await post(undefined)).status).toBe(400);
  await post(null);
  expect(h.state.tmdbKey).toBeUndefined();
});
