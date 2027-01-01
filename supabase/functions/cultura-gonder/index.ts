// Supabase Edge Function: POST /functions/v1/cultura-gonder
//   { url }              → { caption, author, cover, images[], videos[] }  (Instagram gönderisi)
//   { action: "kayitlar" } → { posts[] }  (Kaydet'teki gönderilerde geçen film, dizi ve kitaplar; yalnızca okur)
//   { action: "ekle", posts[] } → { ok }  (Cultura'da incelenmiş gönderileri hazır kayıt olarak ekler; yeniden incelemez)
// Cultura sunucusu (Vercel) çağırır. Kaydet projesinde (Content Bookmark) çalışır ve oradaki APIFY_TOKEN'ı kullanır;
// yalnızca "ekle" yazar; var olan kaydı değiştirmez, silmez. Yetki: çağıran, Cultura'nın özel veri reposuna erişebilen GitHub anahtarını taşımalı.
import { createClient } from "npm:@supabase/supabase-js@2";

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

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };
const admin = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
// Yetki GitHub anahtarıyla verildiği için yalnızca uygulamanın sahibinin (ilk kullanıcı) kayıtlarıyla çalışılır
async function owner(db: ReturnType<typeof admin>) {
  const { data, error } = await db.from("items").select("user_id").order("created_at").limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  return data as { user_id: string } | null;
}

const TALK = /^https:\/\/((www|m|music)\.)?(youtube\.com|youtu\.be|podcasts\.apple\.com)\//;
/** Veritabanı bir seferde en çok 1000 satır verir; kalanı sayfa sayfa alınır. */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let n = 0; n < 10; n++) {
    const { data, error } = await page(n * 1000, n * 1000 + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if ((data || []).length < 1000) break;
  }
  return out;
}

async function saved() {
  const db = admin();
  const first = await owner(db);
  if (!first) return [];
  const items = await all((a, b) => db.from("items")
    .select("id,title,summary,source_url,thumbnail,created_at,works(rank,title,medium,creator,year,note,ext_id,poster,created_at)")
    .eq("user_id", first.user_id).eq("status", "hazir").order("created_at").order("id").range(a, b));
  // Yapım geçmeyen kayıtlardan yalnızca özeti olan video ve podcastler gider; tarif gibi kayıtlar Kaydet'te kalır
  const data = items.filter((x) => x.works.length || (x.summary?.trim() && TALK.test(x.source_url || "")));
  // Gönderiye bağlı olmayan kayıtlar (elle eklenmiş olanlar) tek başlıkta toplanır
  const loose = await all((a, b) => db.from("works")
    .select("rank,title,medium,creator,year,note,ext_id,poster,created_at").eq("user_id", first.user_id).is("item_id", null).order("created_at").order("id").range(a, b));
  return loose.length ? [...data, { id: "elle", title: null, summary: null, source_url: null, thumbnail: null, created_at: loose[0].created_at, works: loose }] : data;
}

// Aynı gönderinin farklı yazılmış bağlantıları aynı anahtarı verir
function linkKey(raw: unknown): string | null {
  const s = String(raw || "");
  const yt = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  if (yt) return `yt:${yt[1]}`;
  const ig = s.match(/instagram\.com\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
  if (ig) return `ig:${ig[1]}`;
  try { const u = new URL(s); const ep = u.searchParams.get("i"); return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/$/, "")}${ep ? `?i=${ep}` : ""}`; } catch { return null; }
}

interface InItem { type?: string; title?: string; local?: string; creator?: string; year?: number; why?: string; tmdbId?: number; poster?: string }
interface InPost { id?: string; url?: string; title?: string; summary?: string; thumb?: string; source?: string; createdAt?: string; again?: boolean; items?: InItem[] }
const cut = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
const MEDIUM: Record<string, string> = { film: "film", series: "dizi", book: "kitap" };
const plain = (s: string) => s.toLocaleLowerCase("tr").replace(/[^\p{L}\p{N}]/gu, "");

async function cover(db: ReturnType<typeof admin>, userId: string, id: string, thumb: unknown): Promise<string | null> {
  const t = String(thumb || "");
  if (/^https:\/\/i\.ytimg\.com\//.test(t)) return t.slice(0, 200);
  const m = t.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]{100,400000})$/);
  if (!m) return null;
  const path = `${userId}/${id}.jpg`;
  const { error } = await db.storage.from("kapaklar").upload(path, Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0)), { contentType: "image/jpeg", upsert: true });
  return error ? null : db.storage.from("kapaklar").getPublicUrl(path).data.publicUrl;
}

async function add(posts: InPost[]) {
  const db = admin();
  const me = await owner(db);
  if (!me) throw new Error("kullanıcı yok");
  const user_id = me.user_id;
  const [{ data: have, error: e1 }, { data: cats, error: e2 }] = await Promise.all([
    db.from("items").select("id,source_url").eq("user_id", user_id).not("source_url", "is", null).order("created_at", { ascending: false }).limit(1000),
    db.from("categories").select("id,type").eq("user_id", user_id),
  ]);
  if (e1 || e2) throw new Error((e1 || e2)!.message);
  const keys = new Map((have || []).map((x) => [linkKey(x.source_url), x.id as string]));
  const fresh: string[] = [];
  for (const p of posts) {
    const id = String(p.id || ""), key = linkKey(p.url);
    if (!/^[0-9a-f-]{36}$/i.test(id) || !key || !/^https:\/\//.test(p.url!)) continue;
    const same = keys.get(key);
    // Kaydet'in kendi kaydına dokunulmaz; burada silinmiş kayıt da geri getirilmez
    if (same ? same !== id : p.again) continue;
    const works = (p.items || []).slice(0, 60).flatMap((w, i) => {
      const title = cut(w.local, 300) || cut(w.title, 300), medium = MEDIUM[String(w.type)];
      return title && medium ? [{ w, title, medium, rank: i + 1 }] : [];
    });
    if (!same) {
      const books = works.filter((w) => w.medium === "kitap").length;
      const kind = !works.length ? "egitim" : books > works.length / 2 ? "kitap" : "film";
      const type = kind === "egitim" ? "youtube" : kind;
      const at = new Date(String(p.createdAt));
      const { data: ins, error } = await db.from("items").upsert({
        id, user_id, source_url: p.url!.slice(0, 1000), kind, title: cut(p.title, 160) || "Cultura'dan eklendi", summary: cut(p.summary, 3000) || "",
        thumbnail: await cover(db, user_id, id, p.thumb), category_id: cats?.find((c) => c.type === type)?.id ?? null, status: "hazir",
        created_at: isNaN(+at) ? new Date().toISOString() : at.toISOString(),
      }, { onConflict: "id", ignoreDuplicates: true }).select("id");
      if (error) throw new Error(error.message);
      if (!ins?.length) continue; // aynı anda başka cihaz ekledi
      keys.set(key, id);
    }
    if (!works.length) continue;
    // Yeniden incelenen gönderide yalnızca eksik olanlar eklenir
    const { data: old, error: e3 } = await db.from("works").select("title").eq("item_id", id);
    if (e3) throw new Error(e3.message);
    const names = new Set((old || []).map((x) => plain(x.title)));
    const rows = works.filter(({ w, title }) => !names.has(plain(title)) && !names.has(plain(String(w.title)))).map(({ w, title, medium, rank }) => ({
      user_id, item_id: id, rank, title, medium, creator: cut(w.creator, 300), year: w.year ? String(w.year).slice(0, 4) : null, note: cut(w.why, 500),
      ext_id: w.tmdbId && medium !== "kitap" ? `tmdb:${medium === "dizi" ? "tv" : "movie"}:${Number(w.tmdbId)}` : null, poster: /^https:\/\//.test(w.poster || "") ? w.poster!.slice(0, 500) : null,
    }));
    if (!rows.length) continue;
    const { data: wk, error: e4 } = await db.from("works").insert(rows).select("id");
    if (e4) { if (!same) await db.from("items").delete().eq("id", id); throw new Error(e4.message); }
    fresh.push(...(wk || []).map((x) => x.id as string));
  }
  // Konu, kapak ve platform bilgisini Kaydet'in kendi işlevi doldurur (Apify kullanmaz)
  for (let i = 0; i < fresh.length; i += 30) {
    EdgeRuntime.waitUntil(fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/eser`, {
      method: "POST", headers: { Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "enrich", workIds: fresh.slice(i, i + 30) }),
    }).then((r) => r.body?.cancel()).catch(() => {}));
  }
}

interface Media { videoUrl?: string; displayUrl?: string }
interface IgPost extends Media { caption?: string; ownerUsername?: string; childPosts?: Media[]; images?: string[]; error?: string }

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST gerekli" }, 405);
  try {
    if (!(await authorized(req))) return json({ error: "Yetkisiz." }, 401);
    const { url, action, posts } = await req.json().catch(() => ({}));
    if (action === "kayitlar") return json({ posts: await saved() });
    if (action === "ekle") {
      if (!Array.isArray(posts) || posts.length > 20) return json({ error: "Geçersiz kayıt." }, 400);
      await add(posts);
      return json({ ok: true });
    }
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
    return json({ caption: String(post.caption || "").slice(0, 8000), author: post.ownerUsername || null, cover: kids[0].displayUrl || post.displayUrl || null, images: [...new Set(images)].slice(0, 20), videos: [...new Set(videos)].slice(0, 3) });
  } catch (e) {
    console.error((e as Error).message);
    return json({ error: "İstek zamanında tamamlanamadı." }, 504);
  }
});
