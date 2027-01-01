import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ state: { subs: [] as unknown[], dataToken: 't' } as Record<string, unknown>, sent: [] as string[], allowed: false }));
vi.mock('web-push', () => ({ setVapidDetails: () => {}, sendNotification: async (_s: unknown, b: string) => { h.sent.push(b); } }));
vi.mock('./common.js', () => ({
  authorize: async () => h.allowed, env: () => '', unseal: (x?: string) => x ?? '', vapidKeys: () => ({ publicKey: 'a', privateKey: 'b' }),
  readState: async () => h.state, writeState: async (s: Record<string, unknown>) => { h.state = s; },
  readRepoFile: async () => ({ data: { data: { subscriptions: [{ id: 'n', name: 'Netflix', status: 'active', cadence: 'monthly', nextRenewal: '2026-12-05', amount: 1, currency: 'TRY' }] } } }),
}));
import { GET } from '../digest';

const call = async (q = '') => { const r = await GET(new Request('https://x/api/digest' + q)); return { status: r.status, text: await r.text() }; };

describe('sabah özeti adresi', () => {
  beforeEach(() => { h.state = { subs: [{ deviceId: 'd', subscription: { endpoint: 'e' } }], dataToken: 't' }; h.sent = []; h.allowed = false; vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime('2027-01-05T06:10:00Z'); });

  it('içerik yetkisiz görülemez, senkron anahtarıyla görülür', async () => {
    expect((await call('?dry=1')).status).toBe(401);
    expect(await call()).toEqual({ status: 200, text: '{"ok":true}' });
    h.allowed = true;
    expect((await call('?dry=1')).text).toContain('Netflix');
  });
  it('günde bir kez ve sabah gider', async () => {
    vi.setSystemTime('2027-01-05T01:00:00Z'); await call(); expect(h.sent.length).toBe(0);
    vi.setSystemTime('2027-01-05T06:10:00Z'); await call(); await call(); expect(h.sent.length).toBe(1);
    vi.setSystemTime('2027-02-05T06:10:00Z'); await call(); expect(h.sent.length).toBe(2);
  });
});
