import { db } from '../db/db';

/* Keşif: Türkçe Vikipedi'den "Tarihte bugün" ve günün maddesi. Günlük önbelleklenir. */

export interface DayEvent { year: string; text: string }
export interface Article { title: string; extract: string; url: string; thumb?: string }
export interface Discover { date: string; events: DayEvent[]; births: DayEvent[]; article?: Article; fetchedAt: string }

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
export const dayTitle = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;

/** Vikipedi wikitext'ini düz metne çevirir: [[a|b]] → b, şablon ve referansları atar. */
export function plain(s: string): string {
  return s
    .replace(/<ref[^>]*\/>/g, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '')
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, '$1')
    .replace(/'{2,}/g, '').replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ').trim();
}

/** "== Olaylar ==" gibi bir bölümün "* [[1984]] - ..." satırlarını çıkarır. */
export function parseSection(wikitext: string, heading: RegExp): DayEvent[] {
  const lines = wikitext.split('\n');
  const out: DayEvent[] = [];
  let inside = false;
  for (const raw of lines) {
    const h = raw.match(/^==\s*([^=].*?)\s*==\s*$/);
    if (h) { inside = heading.test(h[1]); continue; }
    if (!inside || !raw.startsWith('*')) continue;
    const m = plain(raw.replace(/^\*+\s*/, '')).match(/^(?:MÖ\s*)?(\d{1,4})(?:\s*\(.*?\))?\s*[-–—:]\s*(.+)$/);
    if (m && m[2].length > 8) out.push({ year: raw.includes('MÖ') ? `MÖ ${m[1]}` : m[1], text: m[2] });
  }
  return out;
}

/** Günlük sabit, rastgele görünen seçim. */
export function pick<T>(arr: T[], n: number, seed: string): T[] {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { h = (h * 1103515245 + 12345) >>> 0; const j = h % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}

const API = 'https://tr.wikipedia.org';

async function fetchDay(d: Date) {
  const page = encodeURIComponent(dayTitle(d).replace(' ', '_'));
  const r = await fetch(`${API}/w/api.php?action=parse&page=${page}&prop=wikitext&format=json&formatversion=2&origin=*&redirects=1`);
  if (!r.ok) throw new Error(String(r.status));
  const j = (await r.json()) as { parse?: { wikitext?: string } };
  const w = j.parse?.wikitext ?? '';
  return { events: parseSection(w, /^Olaylar/i), births: parseSection(w, /^Doğumlar/i) };
}

interface Summary { title: string; extract?: string; type?: string; content_urls?: { desktop?: { page?: string } }; thumbnail?: { source: string } }
const toArticle = (s: Summary): Article => ({
  title: s.title, extract: s.extract ?? '', url: s.content_urls?.desktop?.page ?? `${API}/wiki/${encodeURIComponent(s.title)}`, thumb: s.thumbnail?.source,
});

async function fetchArticle(d: Date): Promise<Article | undefined> {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  try {
    const r = await fetch(`${API}/api/rest_v1/feed/featured/${y}/${m}/${day}`);
    if (r.ok) { const j = (await r.json()) as { tfa?: Summary }; if (j.tfa?.extract) return toArticle(j.tfa); }
  } catch { /* yedeğe geç */ }
  // Yedek: rastgele, yeterince uzun bir madde
  for (let i = 0; i < 4; i++) {
    const r = await fetch(`${API}/api/rest_v1/page/random/summary`);
    if (!r.ok) break;
    const s = (await r.json()) as Summary;
    if (s.type === 'standard' && (s.extract?.length ?? 0) > 250) return toArticle(s);
  }
  return undefined;
}

export const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export async function getDiscover(d = new Date()): Promise<Discover> {
  const key = `discover:${localDate(d)}`;
  const cached = (await db.local.get(key))?.value as Discover | undefined;
  if (cached) return cached;
  const [day, article] = await Promise.all([fetchDay(d).catch(() => ({ events: [], births: [] })), fetchArticle(d).catch(() => undefined)]);
  const res: Discover = {
    date: localDate(d),
    events: pick(day.events, 3, key).sort((a, b) => Number(a.year.replace('MÖ ', '-')) - Number(b.year.replace('MÖ ', '-'))),
    births: pick(day.births, 2, key + 'b'),
    article, fetchedAt: new Date().toISOString(),
  };
  if (res.events.length || res.article) {
    // eski günleri temizle
    const old = (await db.local.toArray()).filter((x) => x.key.startsWith('discover:') && x.key !== key).map((x) => x.key);
    await db.local.bulkDelete(old);
    await db.local.put({ key, value: res });
  }
  return res;
}
