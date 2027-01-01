// Takip listesi: Kaydet'in channels ve channel_videos tabloları. Akış okuma, Kaydet'in "kanal" işlevindekiyle aynıdır
// (o işlev Kaydet oturumu istediği için buradan çağrılamaz).
// deno-lint-ignore-file no-explicit-any
type Db = any;

/** Kullanıcıya gösterilebilecek hata */
export class UserError extends Error {}

const UA = { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1", "Accept-Language": "tr-TR,tr;q=0.9" };
const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
async function page(url: string) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`YouTube ${r.status}`);
  return r.text();
}

interface Video { video_id: string; title: string; published_at: string | null; thumbnail: string | null; url?: string; duration_min?: number | null }
interface Feed { title: string; thumbnail: string | null; url: string; videos: Video[] }

async function youtubeId(input: string): Promise<{ id: string; thumb: string | null }> {
  let u: URL;
  try { u = new URL(input.startsWith("@") ? `https://www.youtube.com/${encodeURIComponent(input)}` : input); } catch { throw new UserError("Kanalın ya da bir videosunun bağlantısını yapıştır."); }
  const host = u.hostname.replace(/^(www|m)\./, "");
  if (u.protocol !== "https:" || !["youtube.com", "youtu.be"].includes(host)) throw new UserError("Bu bir YouTube ya da podcast bağlantısına benzemiyor.");
  const direct = u.pathname.match(/^\/channel\/(UC[\w-]{22})/);
  let at = direct ? `https://www.youtube.com/channel/${direct[1]}` : `https://www.youtube.com${u.pathname}`;
  const vid = u.href.match(/(?:[?&]v=|youtu\.be\/|shorts\/|live\/)([\w-]{11})/);
  if (vid) {
    const r = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${vid[1]}`)}&format=json`, { signal: AbortSignal.timeout(10000) });
    const author = r.ok ? String((await r.json()).author_url || "") : "";
    if (!author.startsWith("https://www.youtube.com/")) throw new UserError("Bu video bulunamadı ya da gizli.");
    at = author;
  }
  const html = await page(at).catch(() => { throw new UserError("Kanal bulunamadı. Bağlantıyı kontrol et."); });
  const id = direct?.[1] || (html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/)
    || html.match(/"externalId":"(UC[\w-]{22})"/) || html.match(/<meta itemprop="identifier" content="(UC[\w-]{22})"/))?.[1];
  if (!id) throw new UserError("Kanal bulunamadı. Kanalın sayfasını ya da bir videosunu yapıştır.");
  const thumb = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
  return { id, thumb: thumb ? decode(thumb) : null };
}

async function youtubeFeed(id: string): Promise<Feed> {
  const xml = await page(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`);
  const videos = xml.split("<entry>").slice(1).flatMap((e): Video[] => {
    const v = e.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1];
    if (!v || (e.match(/<link rel="alternate" href="([^"]+)"/)?.[1] || "").includes("/shorts/")) return [];
    return [{ video_id: v, title: decode(e.match(/<title>([^<]*)<\/title>/)?.[1] || "Video"), published_at: e.match(/<published>([^<]+)<\/published>/)?.[1] || null, thumbnail: `https://i.ytimg.com/vi/${v}/mqdefault.jpg` }];
  });
  return { title: decode(xml.match(/<author>\s*<name>([^<]*)<\/name>/)?.[1] || "Kanal"), thumbnail: null, url: `https://www.youtube.com/channel/${id}`, videos };
}

async function itunes(path: string): Promise<any[]> {
  const r = await fetch(`https://itunes.apple.com/${path}`, { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`Apple Podcasts ${r.status}`);
  return (await r.json()).results || [];
}
const plain = (s: string) => s.toLocaleLowerCase("tr").replace(/[^\p{L}\p{N}]/gu, "");
const noUo = (u: unknown) => String(u || "").replace(/[?&]uo=\d+/, "");
async function podcastId(input: string): Promise<string> {
  const apple = input.match(/^https:\/\/podcasts\.apple\.com\/.*\/id(\d+)/);
  if (apple) return apple[1];
  const oe = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(input.split("?")[0])}`, { signal: AbortSignal.timeout(10000) });
  const title = oe.ok ? String((await oe.json()).title || "").trim() : "";
  if (!title) throw new UserError("Spotify bağlantısı okunamadı.");
  const ep = (await itunes(`search?${new URLSearchParams({ term: title, entity: "podcastEpisode", country: "tr", limit: "15" })}`)).find((x) => plain(x.trackName || "") === plain(title))
    || (await itunes(`search?${new URLSearchParams({ term: title, entity: "podcast", country: "tr", limit: "10" })}`)).find((x) => plain(x.collectionName || "") === plain(title));
  if (!ep?.collectionId) throw new UserError("Bu podcast Apple Podcasts'te bulunamadı. Adını yazarak aramayı dene.");
  return String(ep.collectionId);
}
async function podcastFeed(id: string): Promise<Feed> {
  const res = await itunes(`lookup?id=${id}&entity=podcastEpisode&limit=25&country=tr`);
  const show = res.find((x) => x.kind === "podcast" || x.wrapperType === "collection");
  if (!show) throw new UserError("Podcast bulunamadı.");
  const videos = res.filter((x) => x.wrapperType === "podcastEpisode" && x.episodeUrl).map((x): Video => ({
    video_id: String(x.trackId), title: x.trackName || "Bölüm", published_at: x.releaseDate || null, thumbnail: x.artworkUrl600 || x.artworkUrl160 || show.artworkUrl600 || null,
    url: noUo(x.trackViewUrl || `https://podcasts.apple.com/podcast/id${id}?i=${x.trackId}`), duration_min: x.trackTimeMillis ? Math.round(x.trackTimeMillis / 60000) : null,
  })).sort((a, b) => String(b.published_at).localeCompare(String(a.published_at)));
  return { title: show.collectionName, thumbnail: show.artworkUrl600 || show.artworkUrl100 || null, url: noUo(show.collectionViewUrl), videos };
}

const ok = (r: { data: any; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data; };

/** Kanalların yeni bölümlerini ekler. Bir kanalın hatası ötekileri durdurmaz. */
async function check(db: Db, user_id: string, force: boolean) {
  const since = new Date(Date.now() - (force ? 60_000 : 3600_000)).toISOString();
  const list = ok(await db.from("channels").select("*").eq("user_id", user_id).or(`last_checked_at.is.null,last_checked_at.lt.${since}`));
  await Promise.allSettled(list.map(async (c: any) => {
    const feed = c.platform === "podcast" ? await podcastFeed(c.channel_id) : await youtubeFeed(c.channel_id);
    const rows = feed.videos.map((v) => ({ ...v, user_id, channel_ref: c.id, status: "yeni" }));
    // Bilinen bölümün durumu değişmez
    if (rows.length) ok(await db.from("channel_videos").upsert(rows, { onConflict: "user_id,video_id", ignoreDuplicates: true }));
    ok(await db.from("channels").update({ last_checked_at: new Date().toISOString(), title: feed.title || c.title }).eq("id", c.id));
  })).then((r) => r.forEach((x) => { if (x.status === "rejected") console.warn("takip", x.reason?.message); }));
}

async function add(db: Db, user_id: string, input: string) {
  const podcast = /^\d+$/.test(input) || /^https:\/\/(podcasts\.apple\.com|open\.spotify\.com)\//.test(input);
  const yt = podcast ? null : await youtubeId(input);
  const id = yt ? yt.id : /^\d+$/.test(input) ? input : await podcastId(input);
  const feed = yt ? await youtubeFeed(id) : await podcastFeed(id);
  const ch = ok(await db.from("channels").upsert(
    { user_id, channel_id: id, platform: podcast ? "podcast" : "youtube", title: feed.title, thumbnail: feed.thumbnail || yt?.thumb || null, url: feed.url, last_checked_at: new Date().toISOString() },
    { onConflict: "user_id,channel_id" }).select("id").single());
  // İlk eklemede yalnızca son bölümler yeni sayılır (Kaydet'teki gibi: video 3, podcast 2)
  const rows = feed.videos.map((v, i) => ({ ...v, user_id, channel_ref: ch.id, status: i < (podcast ? 2 : 3) ? "yeni" : "eski" }));
  if (rows.length) ok(await db.from("channel_videos").upsert(rows, { onConflict: "user_id,video_id", ignoreDuplicates: true }));
}

const UUID = /^[0-9a-f-]{36}$/i;
export async function takip(db: Db, user_id: string, b: { action: string; url?: string; id?: string; q?: string; force?: boolean }) {
  if (b.action === "takipAra") {
    const q = String(b.q || "").trim();
    if (q.length < 2) return { results: [] };
    const res = await itunes(`search?${new URLSearchParams({ term: q, entity: "podcast", country: "tr", limit: "10" })}`);
    return { results: res.map((x) => ({ id: String(x.collectionId), title: x.collectionName, author: x.artistName, thumbnail: x.artworkUrl600 || x.artworkUrl100 || null })) };
  }
  if (b.action === "takipEkle") await add(db, user_id, String(b.url || "").trim());
  else if (b.action === "takipCik" || b.action === "takipGizle") {
    if (!UUID.test(String(b.id))) throw new UserError("Kayıt bulunamadı.");
    if (b.action === "takipCik") ok(await db.from("channels").delete().eq("user_id", user_id).eq("id", b.id));
    else ok(await db.from("channel_videos").update({ status: "gizli" }).eq("user_id", user_id).eq("id", b.id).eq("status", "yeni"));
  } else await check(db, user_id, b.force === true);
  const [channels, videos] = await Promise.all([
    db.from("channels").select("id,title,thumbnail,url,platform").eq("user_id", user_id).order("title"),
    db.from("channel_videos").select("id,channel_ref,video_id,title,published_at,thumbnail,status,url,duration_min").eq("user_id", user_id).neq("status", "gizli").order("published_at", { ascending: false }).limit(400),
  ]);
  return { channels: ok(channels), videos: ok(videos) };
}
