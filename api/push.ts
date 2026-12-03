import * as webpush from 'web-push';
import { authorize, cors, json, readRepoFile, vapidKeys, writeRepoFile } from './_lib/common.js';

export interface StoredSub { deviceId: string; name?: string; subscription: webpush.PushSubscription; at: string }
const FILE = 'push-subscriptions.json';

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

/** Uygulamanın abone olurken kullanacağı genel anahtar. */
export async function GET(req: Request) {
  try { return json(req, { publicKey: vapidKeys().publicKey }); }
  catch (e) { return json(req, { error: (e as Error).message }, 500); }
}

/** { subscription, deviceId, name } kaydeder; { deviceId, remove: true } siler; { deviceId, test: true } deneme bildirimi yollar. */
export async function POST(req: Request) {
  if (!(await authorize(req))) return json(req, { error: 'Yetkisiz.' }, 401);
  const body = (await req.json().catch(() => ({}))) as { subscription?: webpush.PushSubscription; deviceId?: string; name?: string; remove?: boolean; test?: boolean };
  if (!body.deviceId) return json(req, { error: 'deviceId eksik.' }, 400);
  try {
    const { sha, data } = await readRepoFile<{ subs: StoredSub[] }>(FILE);
    let subs = (data?.subs ?? []).filter((s) => s.deviceId !== body.deviceId);
    if (body.test) {
      const mine = data?.subs.find((s) => s.deviceId === body.deviceId);
      if (!mine) return json(req, { error: 'Bu cihaz kayıtlı değil.' }, 404);
      const k = vapidKeys();
      webpush.setVapidDetails('https://pals-source.github.io/cultura/', k.publicKey, k.privateKey);
      await webpush.sendNotification(mine.subscription, JSON.stringify({ title: 'Cultura', body: 'Bildirimler çalışıyor ✓', url: '/' }));
      return json(req, { ok: true });
    }
    if (!body.remove) {
      if (!body.subscription?.endpoint) return json(req, { error: 'Abonelik eksik.' }, 400);
      subs = [...subs, { deviceId: body.deviceId, name: body.name, subscription: body.subscription, at: new Date().toISOString() }];
    }
    await writeRepoFile(FILE, { subs }, sha, body.remove ? 'Bildirim aboneliği kaldırıldı' : 'Bildirim aboneliği');
    return json(req, { ok: true, count: subs.length });
  } catch (e) {
    return json(req, { error: (e as Error).message }, 500);
  }
}
