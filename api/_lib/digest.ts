/* Günlük bildirim özeti: saf fonksiyon (test edilebilir). */

export interface AirEp { date: string; season: number; episode: number }
interface Row { id: string; [k: string]: unknown }
export interface DigestInput {
  contents: (Row & { type: string; title: string; originalTitle?: string; status: string; airing?: { next?: AirEp; lastAired?: AirEp; upcoming?: AirEp[] } })[];
  episodes: (Row & { contentId: string; season: number; number: number })[];
  watchEvents: (Row & { contentId: string; episodeId: string })[];
  subscriptions: (Row & { name: string; status: string; cadence: string; nextRenewal?: string; amount: number | null; currency: string })[];
  knowledge: (Row & { question?: string; answer?: string })[];
  reviews: (Row & { due: string })[];
}

const pad = (n: number) => String(n).padStart(2, '0');
const lbl = (s: number, e: number) => `S${pad(s)}B${pad(e)}`;
const name = (c: { title: string; originalTitle?: string }) => c.originalTitle || c.title;

function addDays(iso: string, n: number) {
  const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Abonelik yenileme tarihini bugüne ya da sonrasına ilerletir. */
export function nextRenewal(date: string, cadence: string, today: string) {
  const [y, m, day] = date.split('-').map(Number);
  const step = cadence === 'yearly' ? 12 : 1;
  for (let k = 0; k < 600; k += step) {
    const last = new Date(Date.UTC(y, m - 1 + k + 1, 0)).getUTCDate(); // ayın son günü
    const d = new Date(Date.UTC(y, m - 1 + k, Math.min(day, last))).toISOString().slice(0, 10);
    if (d >= today) return d;
  }
  return date;
}

export function buildDigest(d: DigestInput, today: string): { title: string; body: string; url: string; tag: string } | null {
  const lines: string[] = [];
  const watched = new Set(d.watchEvents.map((w) => w.episodeId));
  let url = '/';

  // Bugün yayınlanan bölümler
  const airingToday: string[] = [];
  for (const c of d.contents) {
    if (c.type !== 'series' || c.status === 'dropped' || !c.airing) continue;
    const eps = [...(c.airing.upcoming ?? []), ...(c.airing.next ? [c.airing.next] : []), ...(c.airing.lastAired ? [c.airing.lastAired] : [])];
    const e = eps.find((x) => x.date === today);
    if (e) airingToday.push(`${name(c)} ${lbl(e.season, e.episode)}`);
  }
  if (airingToday.length) { lines.push(`Bugün yayında: ${airingToday.slice(0, 3).join(', ')}${airingToday.length > 3 ? ` +${airingToday.length - 3}` : ''}`); url = '/takvim'; }

  // İzlenmemiş yayınlanmış bölümler (izlemeye başlanmış dizilerde)
  const pending: string[] = [];
  for (const c of d.contents) {
    const last = c.airing?.lastAired;
    if (c.type !== 'series' || c.status === 'dropped' || !last || last.date >= today) continue;
    const eps = d.episodes.filter((e) => e.contentId === c.id);
    if (!eps.some((e) => watched.has(e.id))) continue;
    const n = eps.filter((e) => !watched.has(e.id) && (e.season < last.season || (e.season === last.season && e.number <= last.episode))).length;
    if (n) pending.push(`${name(c)} (${n})`);
  }
  if (pending.length && !airingToday.length) lines.push(`İzlenmeyi bekleyen bölümler: ${pending.slice(0, 3).join(', ')}`);

  // Yenilemeler: bugün ya da yarın
  const tomorrow = addDays(today, 1);
  for (const s of d.subscriptions) {
    if (s.status !== 'active' || s.cadence === 'free' || !s.nextRenewal) continue;
    const r = nextRenewal(s.nextRenewal, s.cadence, today);
    if (r === today || r === tomorrow) lines.push(`${s.name} ${r === today ? 'bugün' : 'yarın'} yenileniyor${s.amount !== null ? ` (${s.amount} ${s.currency})` : ''}`);
  }

  // Bekleyen kartlar
  const rev = new Map(d.reviews.map((r) => [r.id, r.due]));
  const due = d.knowledge.filter((k) => k.question?.trim() && k.answer?.trim() && (!rev.get(k.id) || rev.get(k.id)! <= today)).length;
  if (due) lines.push(`${due} bilgi kartı tekrar bekliyor`);

  if (!lines.length) return null;
  return { title: 'Cultura · Bugün', body: lines.join('\n'), url, tag: `digest-${today}` };
}

export function istanbulToday(now = new Date(), tz = 'Europe/Istanbul') {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
