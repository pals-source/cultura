import { authorize, cors, json } from './_lib/common.js';

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

/** Yalnızca bilinen sitelerin resmî oEmbed adresleri çağrılır; kullanıcının verdiği adrese doğrudan gidilmez. */
export function oembedFor(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  const h = u.hostname.replace(/^(www|m|vm|vt)\./, '');
  const q = encodeURIComponent(u.href);
  if (h === 'youtube.com' || h === 'youtu.be') return `https://www.youtube.com/oembed?format=json&url=${q}`;
  if (h === 'tiktok.com') return `https://www.tiktok.com/oembed?url=${q}`;
  return null;
}

/** Gönderi bağlantısından açıklama metnini okur. */
export async function POST(req: Request) {
  if (!(await authorize(req))) return json(req, { error: 'Yetkisiz. Uygulamada senkronun bağlı olması gerekiyor.' }, 401);
  const { url } = (await req.json().catch(() => ({}))) as { url?: string };
  const target = url && oembedFor(url);
  if (!target) return json(req, { error: 'Bu site gönderilerini dışarıya kapalı tutuyor. Gönderinin metnini kopyalayıp yapıştır ya da ekran görüntüsünü ekle.' }, 422);
  try {
    const r = await fetch(target, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; cultura)' } });
    if (!r.ok) throw new Error(String(r.status));
    const j = (await r.json()) as { title?: string; author_name?: string };
    if (!j.title?.trim()) throw new Error('boş');
    return json(req, { text: j.title.slice(0, 5000) });
  } catch {
    return json(req, { error: 'Gönderi okunamadı. Metnini kopyalayıp yapıştırabilir ya da ekran görüntüsünü ekleyebilirsin.' }, 502);
  }
}
