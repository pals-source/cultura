import type { Content, Subscription } from '../db/types';
import { upcomingRenewal } from './money';
import { displayTitle } from './text';

export interface CalEvent { date: string; kind: 'episode' | 'premiere' | 'renewal'; title: string; detail: string; link?: string }

const pad = (n: number) => String(n).padStart(2, '0');
const label = (s: number, e: number) => `S${pad(s)}B${pad(e)}`;

export function buildEvents(contents: Content[], subs: Subscription[], from: string, days = 90): CalEvent[] {
  const end = new Date(from + 'T00:00:00'); end.setDate(end.getDate() + days);
  const endIso = end.toISOString().slice(0, 10);
  const out: CalEvent[] = [];
  for (const c of contents) {
    if (c.type !== 'series' || !c.airing || c.status === 'dropped') continue;
    const list: { date: string; season: number; episode: number; name?: string }[] = c.airing.upcoming?.length ? c.airing.upcoming : c.airing.next ? [c.airing.next] : [];
    const seen = new Set<string>();
    for (const e of list) {
      if (e.date < from || e.date > endIso) continue;
      const k = `${e.season}-${e.episode}`; if (seen.has(k)) continue; seen.add(k);
      out.push({
        date: e.date, kind: e.episode === 1 ? 'premiere' : 'episode', title: displayTitle(c).main,
        detail: `${e.episode === 1 ? `${e.season}. sezon başlıyor · ` : ''}${label(e.season, e.episode)}${e.name && !/^(Bölüm|Episode) \d+$/.test(e.name) ? ` · ${e.name}` : ''}`,
        link: `/arsiv/${c.id}`,
      });
    }
  }
  for (const s of subs) {
    if (s.status !== 'active' || s.cadence === 'free' || !s.nextRenewal) continue;
    let d = upcomingRenewal(s, new Date(from + 'T12:00:00'));
    let guard = 0;
    while (d && d <= endIso && guard++ < 2) {
      out.push({ date: d, kind: 'renewal', title: s.name, detail: `Üyelik yenileniyor${s.amount !== null ? ` · ${s.amount.toLocaleString('tr-TR')} ${s.currency}` : ''}` });
      const nx = new Date(d + 'T12:00:00');
      if (s.cadence === 'yearly') nx.setFullYear(nx.getFullYear() + 1); else nx.setMonth(nx.getMonth() + 1);
      d = nx.toISOString().slice(0, 10);
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'tr'));
}

const esc = (s: string) => s.replace(/[\;,]/g, (m) => '\\' + m).replace(/\n/g, '\\n');

/** iOS/macOS Takvim'e eklenebilen .ics içeriği (tüm gün etkinlikler). */
export function toIcs(events: CalEvent[]): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Cultura//TR', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Cultura'];
  for (const e of events) {
    const d = e.date.replace(/-/g, '');
    const next = new Date(e.date + 'T12:00:00'); next.setDate(next.getDate() + 1);
    lines.push('BEGIN:VEVENT', `UID:${d}-${encodeURIComponent(e.title + e.detail).slice(0, 60)}@cultura`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${next.toISOString().slice(0, 10).replace(/-/g, '')}`,
      `SUMMARY:${esc(`${e.title} · ${e.detail}`)}`, 'TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
