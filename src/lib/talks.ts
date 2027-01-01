import type { Chapter, Post, TalkDetail } from '../db/types';
import { youtubeUrl } from '../../api/_lib/links';
import { matches } from './text';

/* YouTube ve podcast özetleri: gönderilerin (posts) video ve podcast olanları. */

export const isTalk = (p: Post) => (p.source === 'youtube' || p.source === 'podcast') && !p.aside;

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const list = (v: unknown, max: number, n: number) => (Array.isArray(v) ? v : []).flatMap((x) => str(x, max) ?? []).slice(0, n);

/** Yapay zekâdan ya da Kaydet'ten gelen ayrıntıları güvenli biçime getirir; hiçbiri yoksa undefined. */
export function toDetail(o: { points?: unknown; tips?: unknown; facts?: unknown; chapters?: unknown; view?: unknown }): TalkDetail | undefined {
  const rows = (v: unknown) => (Array.isArray(v) ? v : []).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object');
  const d: TalkDetail = {};
  const points = list(o.points, 500, 20), tips = list(o.tips, 500, 15);
  const facts = rows(o.facts).flatMap((f) => { const label = str(f.label, 100), value = str(f.value, 400); return label && value ? [{ label, value }] : []; }).slice(0, 25);
  const chapters = rows(o.chapters).flatMap((c): Chapter[] => {
    const title = str(c.title, 160), time = str(c.time, 10);
    return title ? [{ title, ...(time && seconds(time) !== undefined && { time }), ...(str(c.summary, 800) && { summary: str(c.summary, 800) }) }] : [];
  }).slice(0, 30);
  const v = (o.view ?? {}) as Record<string, unknown>;
  const stance = str(v.stance, 1200), contested = list(v.contested, 500, 10);
  if (points.length) d.points = points;
  if (chapters.length) d.chapters = chapters;
  if (tips.length) d.tips = tips;
  if (facts.length) d.facts = facts;
  if (stance || contested.length) d.view = { ...(stance && { stance }), ...(contested.length && { contested }) };
  return Object.keys(d).length ? d : undefined;
}

/** "12:30" ya da "1:02:30" → saniye */
export function seconds(time: string): number | undefined {
  if (!/^\d{1,3}(:\d{2}){1,2}$/.test(time)) return undefined;
  return time.split(':').reduce((n, x) => n * 60 + Number(x), 0);
}
/** "32 dakika", "28:10" ya da sayı → dakika */
export function toMinutes(v: unknown): number | undefined {
  if (typeof v === 'number') return v > 0 && v < 1500 ? Math.round(v) : undefined;
  if (typeof v !== 'string') return undefined;
  const t = v.trim(), s = seconds(t);
  if (s !== undefined) return Math.max(1, Math.round(s / 60));
  const h = Number(t.match(/(\d+)\s*(?:saat|sa)/i)?.[1] ?? 0), m = Number(t.match(/(\d+)\s*(?:dakika|dk)/i)?.[1] ?? 0);
  return h * 60 + m || undefined;
}
export const formatMinutes = (m: number) => (m < 60 ? `${m} dk` : `${Math.floor(m / 60)} sa${m % 60 ? ` ${m % 60} dk` : ''}`);

/** Bölümün başladığı ana giden bağlantı; yalnızca YouTube'da. */
export function chapterUrl(p: Post, c: Chapter): string | undefined {
  const yt = p.url && youtubeUrl(p.url), s = c.time && seconds(c.time);
  return yt && typeof s === 'number' ? `${yt}&t=${s}s` : undefined;
}
export const openLabel = (p: Post) => (p.source === 'youtube' ? 'YouTube’da izle' : /spotify\.com/.test(p.url ?? '') ? 'Spotify’da dinle' : p.source === 'podcast' ? 'Apple Podcasts’te dinle' : 'Gönderiyi aç');

/** En çok özeti olan konu başta. */
export function topicsOf(posts: Post[]): [string, number][] {
  const n = new Map<string, number>();
  for (const p of posts) if (p.topic) n.set(p.topic, (n.get(p.topic) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr'));
}
export const matchTalk = (q: string, p: Post) => matches(q, p.title, p.summary, p.channel, p.topic, ...(p.detail?.points ?? []), ...(p.detail?.tips ?? []),
  ...(p.detail?.facts ?? []).flatMap((f) => [f.label, f.value]), ...(p.detail?.chapters ?? []).flatMap((c) => [c.title, c.summary]));
