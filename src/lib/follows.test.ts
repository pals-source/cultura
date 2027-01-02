import { expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';

const server = vi.hoisted(() => ({ callFollows: vi.fn(), Offline: class extends Error {} }));
vi.mock('./server', () => server);
vi.mock('./sync', () => ({ getSyncState: () => ({ status: 'ok' }) }));
import { getFollows, refreshFollows } from './follows';

it('Kaydet’te yeni takip edilen kanal uygulamaya dönünce görünür', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1e12 });
  const ch = (id: string) => ({ id, title: id, platform: 'youtube' });
  server.callFollows.mockResolvedValueOnce({ channels: [ch('a')], videos: [] }).mockResolvedValue({ channels: [ch('a'), ch('b')], videos: [] });
  await refreshFollows(); await refreshFollows();
  expect(server.callFollows).toHaveBeenCalledTimes(1);
  vi.setSystemTime(1e12 + 60_000);
  await refreshFollows();
  expect((await getFollows())?.channels.map((c) => c.id)).toEqual(['a', 'b']);
  vi.useRealTimers();
});
