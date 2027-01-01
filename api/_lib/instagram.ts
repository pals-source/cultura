import { env, type JobResult } from './common.js';
import { AiError, type MediaPart, uploadMedia } from './ai.js';

const BRIDGE = () => env('GONDER_URL') || 'https://lqryuqzzenbnadzltjgv.supabase.co/functions/v1/cultura-gonder';
const HINT = ' Ekran görüntüsünü ekleyerek devam edebilirsin.';

export interface IgPost { caption: string; images: string[]; videos: string[]; cover?: string }
async function kaydet<T>(token: string, body: object): Promise<T> {
  const r = await fetch(BRIDGE(), {
    method: 'POST', signal: AbortSignal.timeout(40000),
    headers: { 'Content-Type': 'application/json', 'x-cultura-token': token }, body: JSON.stringify(body),
  });
  const j = (await r.json().catch(() => null)) as T | null;
  if (!r.ok || !j) throw new Error(`kaydet ${r.status}`);
  return j;
}
/** Kaydet'teki gönderiler ve içlerinde geçen yapımlar. */
export const readSaved = async (token: string) => (await kaydet<{ posts: unknown[] }>(token, { action: 'kayitlar' })).posts;
/** Burada incelenmiş gönderileri Kaydet'e hazır kayıt olarak ekler. */
export const addSaved = (token: string, posts: unknown[]) => kaydet<{ ok: boolean }>(token, { action: 'ekle', posts });

/** Kullanıcıya gösterilebilecek takip hatası (ör. kanal bulunamadı) */
export class FollowError extends Error {}
export async function follows(token: string, body: object): Promise<unknown> {
  const r = await fetch(BRIDGE(), {
    method: 'POST', signal: AbortSignal.timeout(55000),
    headers: { 'Content-Type': 'application/json', 'x-cultura-token': token }, body: JSON.stringify(body),
  });
  const j = (await r.json().catch(() => null)) as { error?: string } | null;
  if (r.status === 422 && j?.error) throw new FollowError(j.error);
  if (!r.ok || !j) throw new Error(`kaydet ${r.status}`);
  return j;
}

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
  return { caption: j.caption ?? '', images: (j.images ?? []).filter(okHost), videos: (j.videos ?? []).filter(okHost), cover: j.cover && okHost(j.cover) ? j.cover : undefined };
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

/** Listede gösterilecek kapak. Instagram'ın adresleri birkaç günde geçersizleştiği için görüntünün kendisi verilir. */
export async function instagramCover(post: IgPost): Promise<JobResult['cover']> {
  if (!post.cover) return undefined;
  try { const d = await download(post.cover, 3_000_000); return { mime: d.mime, data: d.data.toString('base64') }; } catch { return undefined; }
}

/** Görselleri istek içine koyar, videoları Gemini'ye yükler. Alınamayan parça atlanır. */
export async function instagramMedia(key: string, post: IgPost): Promise<MediaPart[]> {
  const got = await Promise.allSettled([
    ...post.videos.slice(0, 2).map(async (v): Promise<MediaPart> => {
      const d = await download(v, 100_000_000);
      return uploadMedia(key, d.data, d.mime.startsWith('video/') ? d.mime : 'video/mp4');
    }),
    ...post.images.slice(0, 12).map(async (v): Promise<MediaPart> => {
      const d = await download(v, 15_000_000);
      const mimeType = /^image\/(jpeg|png|webp|heic)$/.test(d.mime) ? d.mime : 'image/jpeg';
      // İstek toplamda 20 MB ile sınırlı; büyük görseller ayrıca yüklenir
      if (d.data.length > 1_000_000) return uploadMedia(key, d.data, mimeType);
      return { inlineData: { mimeType, data: d.data.toString('base64') } };
    }),
  ]);
  got.forEach((g) => { if (g.status === 'rejected') console.warn('instagram medya', (g.reason as Error).message); });
  return got.flatMap((g) => (g.status === 'fulfilled' ? [g.value] : []));
}
