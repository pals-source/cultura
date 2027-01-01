import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ ok: true }));
vi.mock('./common.js', () => ({
  authorize: async () => h.ok, cors: () => ({}),
  json: (_: Request, b: unknown, status = 200) => new Response(JSON.stringify(b), { status }),
}));
const LIST = 'tconst\taverageRating\tnumVotes\ntt0000001\t5.7\t2100\ntt0903747\t9.5\t2400000\ntt09037470\t4.1\t12\n';
const net = vi.fn();
const load = async () => { vi.resetModules(); return (await import('../imdb.js')).GET; };
const req = (ids: string) => new Request(`http://x/api/imdb?ids=${ids}`);
beforeEach(() => { h.ok = true; net.mockReset().mockImplementation(async () => new Response(gzipSync(LIST))); vi.stubGlobal('fetch', net); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('puanı tam kimlikle bulur, listeyi bir kez indirir', async () => {
  const GET = await load();
  const [a, b] = await Promise.all([GET(req('tt0903747,tt09037470')), GET(req('tt0000001,tt7777777'))]);
  expect(await a.json()).toEqual({ ratings: { tt0903747: [9.5, 2400000], tt09037470: [4.1, 12] } });
  expect(await b.json()).toEqual({ ratings: { tt0000001: [5.7, 2100] } });
  expect(net).toHaveBeenCalledTimes(1);
});
it('yetkisiz ve bozuk istekte listeyi indirmez', async () => {
  const GET = await load();
  for (const q of ['', 'nm0000001', 'tt0903747,x']) expect((await GET(req(q))).status).toBe(400);
  h.ok = false;
  expect((await GET(req('tt0903747'))).status).toBe(401);
  expect(net).not.toHaveBeenCalled();
});
it('ertesi gün yenileyemezse eldeki listeyi kullanır; hiç liste yoksa hata verir', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const GET = await load();
  await GET(req('tt0903747'));
  net.mockImplementation(async () => new Response('', { status: 503 }));
  vi.setSystemTime(Date.now() + 2 * 864e5);
  expect((await (await GET(req('tt0903747'))).json()).ratings.tt0903747[0]).toBe(9.5);
  expect((await (await load())(req('tt0903747'))).status).toBe(502);
});
