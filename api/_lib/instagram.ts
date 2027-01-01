import { env } from './common.js';
import { AiError, type MediaPart, uploadMedia } from './ai.js';

/** Gönderi bağlantısını tek biçime getirir; gönderi ya da reel değilse null. */
export function instagramUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (!/^(www\.|m\.)?(instagram\.com|instagr\.am)$/.test(u.hostname)) return null;
  const m = u.pathname.match(/^\/(?:(?!share\/)[\w.]+\/)?(p|reel|reels|tv)\/([\w-]{5,40})(?:\/|$)/);
  return m ? `https://www.instagram.com/${m[1] === 'reels' ? 'reel' : m[1]}/${m[2]}/` : null;
}

const BRIDGE = () => env('GONDER_URL') || 'https://lqryuqzzenbnadzltjgv.supabase.co/functions/v1/cultura-gonder';
const HINT = ' Ekran görüntüsünü ekleyerek devam edebilirsin.';

export interface IgPost { caption: string; images: string[]; videos: string[] }
/** Gönderinin açıklamasını ve görsel adreslerini Kaydet'in sunucusundan ister. */
export async function readInstagram(url: string, token: string): Promise<IgPost> {
  const r = await fetch(BRIDGE(), {
    method: 'POST', signal: AbortSignal.timeout(85000),
    headers: { 'Content-Type': 'application/json', 'x-cultura-token': token }, body: JSON.stringify({ url }),
  }).catch(() => null);
  const j = (await r?.json().catch(() => null)) as (Partial<IgPost> & { error?: string }) | null;
  if (!r?.ok || !j) {
    console.warn('instagram', r?.status ?? 'süre', j?.error ?? '');
    throw new AiError((j?.error ?? 'Instagram gönderisi alınamadı.') + HINT, 502);
  }
  return { caption: j.caption ?? '', images: (j.images ?? []).filter(okHost), videos: (j.videos ?? []).filter(okHost) };
}

/** Yalnızca Instagram'ın kendi görsel sunucularından indirilir. */
export function okHost(u: string) {
  try { const x = new URL(u); return x.protocol === 'https:' && /(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(x.hostname); } catch { return false; }
}

async function download(u: string, max: number) {
  const r = await fetch(u, { signal: AbortSignal.timeout(40000), redirect: 'error' });
  if (!r.ok) throw new Error(`indirme ${r.status}`);
  if (Number(r.headers.get('content-length') ?? 0) > max) throw new Error('çok büyük');
  const data = Buffer.from(await r.arrayBuffer());
  if (data.length > max) throw new Error('çok büyük');
  return { data, mime: (r.headers.get('content-type') ?? '').split(';')[0] };
}

/** Görselleri istek içine koyar, videoları Gemini'ye yükler. Alınamayan parça atlanır. */
export async function instagramMedia(key: string, post: IgPost): Promise<MediaPart[]> {
  const got = await Promise.allSettled([
    ...post.videos.slice(0, 2).map(async (v): Promise<MediaPart> => {
      const d = await download(v, 100_000_000);
      return uploadMedia(key, d.data, d.mime.startsWith('video/') ? d.mime : 'video/mp4');
    }),
    ...post.images.slice(0, 12).map(async (v): Promise<MediaPart> => {
      const d = await download(v, 1_000_000);
      return { inlineData: { mimeType: /^image\/(jpeg|png|webp|heic)$/.test(d.mime) ? d.mime : 'image/jpeg', data: d.data.toString('base64') } };
    }),
  ]);
  got.forEach((g) => { if (g.status === 'rejected') console.warn('instagram medya', (g.reason as Error).message); });
  return got.flatMap((g) => (g.status === 'fulfilled' ? [g.value] : []));
}
