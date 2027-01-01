import * as webpush from 'web-push';
import { authorize, env, readRepoFile, readState, unseal, vapidKeys, writeState } from './_lib/common.js';
import { buildDigest, istanbulToday, type AirEp, type DigestInput } from './_lib/digest.js';

/* Vercel Cron her sabah çağırır (vercel.json). Adres herkese açık olduğu için:
 * özetin içeriği yalnızca senkron anahtarıyla (?dry=1) görülür, yetkisiz çağrıya hiçbir ayrıntı dönmez,
 * bildirim günde bir kez ve sabah 8'den sonra gider; başkasının çağırması fazladan bildirim üretmez. */

async function freshAiring(contents: DigestInput['contents'], token: string) {
  if (!token) return;
  const ae = (e?: { air_date?: string; season_number: number; episode_number: number } | null): AirEp | undefined =>
    e?.air_date ? { date: e.air_date, season: e.season_number, episode: e.episode_number } : undefined;
  const series = contents.filter((c) => c.type === 'series' && c.status !== 'dropped' && typeof (c as { externalIds?: { tmdb?: string } }).externalIds?.tmdb === 'string').slice(0, 40);
  await Promise.all(series.map(async (c) => {
    const id = (c as unknown as { externalIds: { tmdb: string } }).externalIds.tmdb;
    if (!id.startsWith('tv/')) return;
    const isV4 = token.startsWith('ey');
    const url = `https://api.themoviedb.org/3/${id}?language=tr-TR${isV4 ? '' : `&api_key=${token}`}`;
    try {
      const r = await fetch(url, { headers: isV4 ? { Authorization: `Bearer ${token}` } : {} });
      if (!r.ok) return;
      const d = (await r.json()) as { next_episode_to_air?: never; last_episode_to_air?: never };
      c.airing = { ...c.airing, next: ae(d.next_episode_to_air), lastAired: ae(d.last_episode_to_air) };
    } catch { /* eski bilgiyle devam */ }
  }));
}

const done = () => Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });

export async function GET(req: Request) {
  const dry = new URL(req.url).searchParams.has('dry');
  if (dry && !(await authorize(req))) return new Response('Yetkisiz', { status: 401 });
  try {
    const r = await run(dry);
    if (dry) return Response.json(r, { headers: { 'Cache-Control': 'no-store' } });
    console.log('digest', JSON.stringify({ sent: r.sent, reason: r.reason }));
  } catch (e) {
    console.error('digest', (e as Error).message);
    // Cron kaydında görünsün; ayrıntı yalnızca sunucu kaydında
    return new Response('Hata', { status: 500 });
  }
  return done();
}

async function run(dry: boolean): Promise<{ sent?: number; reason?: string; today?: string; digest?: unknown }> {
  const tz = env('TZ_NAME') || 'Europe/Istanbul';
  const now = new Date();
  const today = istanbulToday(now, tz);
  const state = await readState();
  if (!dry) {
    if (state.digestSent === today) return { sent: 0, reason: 'bugün gönderildi' };
    if (Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(now)) < 8) return { sent: 0, reason: 'henüz erken' };
    if (!state.subs.length) return { sent: 0, reason: 'bildirim açan cihaz yok' };
  }
  const dataToken = env('DATA_TOKEN') || unseal(state.dataToken);
  if (!dataToken) return { sent: 0, reason: 'henüz hiçbir cihaz bildirimleri açmadı' };
  const { data } = await readRepoFile<{ data: DigestInput }>('data.json', dataToken);
  if (!data) return { sent: 0, reason: 'veri yok' };
  const input = data.data;
  for (const k of ['contents', 'episodes', 'watchEvents', 'subscriptions', 'knowledge', 'reviews'] as const) input[k] ??= [] as never;
  await freshAiring(input.contents, env('TMDB_TOKEN') || unseal(state.tmdbKey));
  const digest = buildDigest(input, today);
  if (dry) return { today, digest };
  if (!digest) return { sent: 0, reason: 'bugün bildirilecek bir şey yok' };

  const k = vapidKeys();
  webpush.setVapidDetails('https://pals-source.github.io/cultura/', k.publicKey, k.privateKey);
  const dead: string[] = [];
  let sent = 0;
  await Promise.all(state.subs.map(async (s) => {
    try { await webpush.sendNotification(s.subscription as webpush.PushSubscription, JSON.stringify(digest), { TTL: 6 * 3600 }); sent++; }
    catch (e) { const code = (e as { statusCode?: number }).statusCode; if (code === 404 || code === 410) dead.push(s.deviceId); }
  }));
  if (sent || dead.length) {
    // Okuma başarısız olursa boş döner; o zaman kayıtlı anahtarları ezme
    const again = await readState();
    const fresh = again.subs.length ? again : state;
    await writeState({ ...fresh, subs: fresh.subs.filter((s) => !dead.includes(s.deviceId)), ...(sent ? { digestSent: today } : {}) });
  }
  return { sent };
}
