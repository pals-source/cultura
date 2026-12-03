import * as webpush from 'web-push';
import { env, readRepoFile, readState, unseal, vapidKeys, writeState } from './_lib/common.js';
import { buildDigest, istanbulToday, type AirEp, type DigestInput } from './_lib/digest.js';

/* Vercel Cron her sabah çağırır (vercel.json). Elle de çağrılabilir: /api/digest?dry=1 yalnızca önizler. */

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

export async function GET(req: Request) {
  const url = new URL(req.url);
  const secret = env('CRON_SECRET');
  if (secret && req.headers.get('authorization') !== `Bearer ${secret}` && url.searchParams.get('key') !== secret)
    return new Response('Yetkisiz', { status: 401 });

  const state = await readState();
  const dataToken = env('DATA_TOKEN') || unseal(state.dataToken);
  if (!dataToken) return Response.json({ sent: 0, reason: 'henüz hiçbir cihaz bildirimleri açmadı' });
  const { data } = await readRepoFile<{ data: DigestInput }>('data.json', dataToken);
  if (!data) return Response.json({ sent: 0, reason: 'veri yok' });
  const input = data.data;
  for (const k of ['contents', 'episodes', 'watchEvents', 'subscriptions', 'knowledge', 'reviews'] as const) input[k] ??= [] as never;
  await freshAiring(input.contents, env('TMDB_TOKEN') || unseal(state.tmdbKey));
  const today = istanbulToday(new Date(), env('TZ_NAME') || 'Europe/Istanbul');
  const digest = buildDigest(input, today);
  if (url.searchParams.get('dry')) return Response.json({ today, digest });
  if (!digest) return Response.json({ sent: 0, reason: 'bugün bildirilecek bir şey yok' });

  const subs = state.subs;
  const k = vapidKeys();
  webpush.setVapidDetails('https://pals-source.github.io/cultura/', k.publicKey, k.privateKey);
  const dead: string[] = [];
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try { await webpush.sendNotification(s.subscription as webpush.PushSubscription, JSON.stringify(digest), { TTL: 6 * 3600 }); sent++; }
    catch (e) { const code = (e as { statusCode?: number }).statusCode; if (code === 404 || code === 410) dead.push(s.deviceId); }
  }));
  if (dead.length) await writeState({ ...state, subs: subs.filter((s) => !dead.includes(s.deviceId)) }).catch(() => {});
  return Response.json({ today, sent, removed: dead.length });
}
