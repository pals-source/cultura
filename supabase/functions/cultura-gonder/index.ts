// Supabase Edge Function: POST /functions/v1/cultura-gonder  { url } → { caption, author, images[], videos[] }
// Cultura sunucusu (Vercel) çağırır. Kaydet projesinde (Content Bookmark) çalışır ve oradaki APIFY_TOKEN'ı kullanır;
// hiçbir tabloya dokunmaz. Yetki: çağıran, Cultura'nın özel veri reposuna erişebilen GitHub anahtarını taşımalı.
const json = (b: unknown, status = 200) => Response.json(b, { status });
const DATA_REPO = "pals-source/cultura-data";

async function authorized(req: Request) {
  const auth = req.headers.get("x-cultura-token") || "";
  if (!auth) return false;
  const r = await fetch(`https://api.github.com/repos/${DATA_REPO}`, {
    headers: { Authorization: `Bearer ${auth}`, Accept: "application/vnd.github+json", "User-Agent": "cultura-gonder" }, signal: AbortSignal.timeout(10000),
  });
  await r.body?.cancel();
  return r.ok;
}

interface Media { videoUrl?: string; displayUrl?: string }
interface IgPost extends Media { caption?: string; ownerUsername?: string; childPosts?: Media[]; images?: string[]; error?: string }

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST gerekli" }, 405);
  try {
    if (!(await authorized(req))) return json({ error: "Yetkisiz." }, 401);
    const { url } = await req.json().catch(() => ({}));
    const m = String(url || "").match(/^https:\/\/www\.instagram\.com\/(p|reel|tv)\/([A-Za-z0-9_-]{5,40})\/$/);
    if (!m) return json({ error: "Geçersiz Instagram bağlantısı." }, 400);
    const token = (Deno.env.get("APIFY_TOKEN") || "").trim();
    if (!token) return json({ error: "Sunucuda APIFY_TOKEN tanımlı değil." }, 500);
    const r = await fetch("https://api.apify.com/v2/acts/apify~instagram-scraper/run-sync-get-dataset-items?timeout=60", {
      method: "POST", signal: AbortSignal.timeout(70000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ directUrls: [m[0]], resultsType: "posts", resultsLimit: 1, addParentData: false }),
    });
    if (r.status === 402) return json({ error: "Instagram okuma hizmetinin aylık ücretsiz hakkı bitti." }, 402);
    const data = await r.json().catch(() => null);
    const post: IgPost | null = Array.isArray(data) ? data[0] : null;
    if (!post || post.error) return json({ error: "Instagram gönderisi alınamadı; gizli ya da silinmiş olabilir." }, 422);
    const kids = post.childPosts?.length ? post.childPosts : [post];
    const videos = kids.map((c) => c.videoUrl).filter(Boolean);
    const images = [...kids.filter((c) => !c.videoUrl).map((c) => c.displayUrl), ...(post.childPosts?.length ? [] : post.images || [])].filter(Boolean);
    return json({ caption: String(post.caption || "").slice(0, 8000), author: post.ownerUsername || null, images: [...new Set(images)].slice(0, 20), videos: [...new Set(videos)].slice(0, 3) });
  } catch (e) {
    console.error((e as Error).message);
    return json({ error: "Instagram gönderisi zamanında alınamadı." }, 504);
  }
});
