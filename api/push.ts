import * as webpush from 'web-push';
import { authorize, bearer, cors, json, readState, seal, vapidKeys, writeState, type StoredSub } from './_lib/common.js';

export type { StoredSub };

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

/** Uygulamanın abone olurken kullanacağı genel anahtar. */
export async function GET(req: Request) {
  try { return json(req, { publicKey: vapidKeys().publicKey }); }
  catch (e) { return json(req, { error: (e as Error).message }, 500); }
}

/**
 * { subscription, deviceId, name, tmdbKey? } kaydeder; { deviceId, remove: true } siler; { deviceId, test: true } deneme bildirimi yollar.
 * Sabah özeti için uygulamanın senkron anahtarı (ve varsa TMDB anahtarı) sunucuda şifreli saklanır.
 */
export async function POST(req: Request) {
  if (!(await authorize(req))) return json(req, { error: 'Yetkisiz. Uygulamada senkronun bağlı olması gerekiyor.' }, 401);
  const body = (await req.json().catch(() => ({}))) as { subscription?: StoredSub['subscription']; deviceId?: string; name?: string; remove?: boolean; test?: boolean; tmdbKey?: string };
  if (!body.deviceId) return json(req, { error: 'deviceId eksik.' }, 400);
  try {
    const state = await readState();
    if (body.test) {
      const mine = state.subs.find((s) => s.deviceId === body.deviceId);
      if (!mine) return json(req, { error: 'Bu cihaz kayıtlı değil. Bildirimleri kapatıp yeniden aç.' }, 404);
      const k = vapidKeys();
      webpush.setVapidDetails('https://pals-source.github.io/cultura/', k.publicKey, k.privateKey);
      await webpush.sendNotification(mine.subscription as webpush.PushSubscription, JSON.stringify({ title: 'Cultura', body: 'Bildirimler çalışıyor ✓', url: '/' }));
      return json(req, { ok: true });
    }
    state.subs = state.subs.filter((s) => s.deviceId !== body.deviceId);
    if (!body.remove) {
      if (!body.subscription?.endpoint) return json(req, { error: 'Abonelik eksik.' }, 400);
      state.subs.push({ deviceId: body.deviceId, name: body.name, subscription: body.subscription, at: new Date().toISOString() });
      state.dataToken = seal(bearer(req));
      if (body.tmdbKey) state.tmdbKey = seal(body.tmdbKey.trim());
    }
    await writeState(state);
    return json(req, { ok: true, count: state.subs.length });
  } catch (e) {
    return json(req, { error: (e as Error).message }, 500);
  }
}
