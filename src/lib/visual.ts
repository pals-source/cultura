import type { Content, Visual, VisualLink, VisualPerson, VisualStep } from '../db/types';
import type { AskKind } from './ask';
import { normalize } from './text';
import type { CastMember } from './tmdb';

/* Görselli cevap: yapay zekâdan kişi, ilişki ve adım olarak istenir; doğrulanıp ekranda çizilir. */

export const BONDS = { aile: 'Aile', ask: 'Aşk', dost: 'Dost', is: 'İş', karsit: 'Karşıt', diger: 'Diğer' } as const;
export type Bond = keyof typeof BONDS;

/** Bu soru görselli cevaplanabilir mi. Henüz başlanmamış içerikte anlatılacak olay yoktur. */
export function visualKind(c: Content, kind: AskKind, boundary: string | undefined): 'people' | 'steps' | null {
  if (!['book', 'film', 'series', 'documentary'].includes(c.type)) return null;
  if (kind === 'characters') return 'people';
  if (kind === 'summary' && c.status !== 'planned' && boundary !== '%0' && !boundary?.startsWith('henüz')) return 'steps';
  return null;
}

export function visualInstruction(c: Content, kind: 'people' | 'steps'): string {
  const people = '"people":[{"name":"kısa ad","actor":"oyuncunun adı ya da boş","role":"en çok 12 kelimelik tanım","group":"ait olduğu çevre, en çok 3 kelime"}]';
  const shape = kind === 'people'
    ? `{${people},"links":[{"a":"ad","b":"ad","label":"en çok 3 kelime, iki yönden de okunabilen ilişki; ör. iş arkadaşı, baba-kız, rakip","bond":"aile|ask|dost|is|karsit|diger"}]}`
    : `{"steps":[{"title":"en çok 5 kelime","text":"en çok 2 kısa cümle","who":["ad"]${c.type === 'series' ? ',"season":1,"episode":1' : ''}}],${people}}`;
  return [
    'Cevabı yalnızca aşağıdaki biçimde geçerli JSON olarak ver, başka hiçbir şey yazma:',
    shape,
    kind === 'people'
      ? 'En önemli 4-9 kişiyi önem sırasıyla yaz. links yalnızca people içindeki adları kullansın ve en merkezdeki kişinin bağlarını mutlaka içersin.'
      : `Olayları oluş sırasıyla 4-8 adımda anlat.${c.type === 'series' ? ' season ve episode olayın geçtiği bölümdür; emin değilsen yazma.' : ''} who içindeki herkes people içinde de olsun.`,
    'Spoiler sınırı kişi tanımları, çevreler ve ilişkiler için de geçerlidir. Emin olmadığın kişiyi, oyuncuyu ya da olayı yazma. Bu içeriği tanımıyorsan boş listeler ver.',
  ].join('\n');
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const int = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 1000 ? n : undefined; };

/** Cevabı doğrular; kaldığı yerden sonraki bölümlere ait adımları atar. Kullanılamıyorsa null. */
export function parseVisual(raw: string, kind: 'people' | 'steps', boundary?: string): Visual | null {
  let j: Record<string, unknown>;
  try { j = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)); } catch { return null; }
  const people: VisualPerson[] = [];
  for (const p of arr(j.people)) {
    const name = str(p.name, 40);
    if (!name || people.some((x) => normalize(x.name) === normalize(name))) continue;
    people.push({ name, role: str(p.role, 160), actor: str(p.actor, 60) || undefined, group: str(p.group, 32) || undefined });
  }
  const known = (v: unknown) => { const n = normalize(str(v, 40)); return n ? people.find((p) => normalize(p.name) === n)?.name : undefined; };
  if (kind === 'people') {
    if (!people.length) return null;
    const links: VisualLink[] = [];
    for (const l of arr(j.links)) {
      const a = known(l.a), b = known(l.b), label = str(l.label, 32);
      if (!a || !b || a === b || !label || links.some((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))) continue;
      const bond = str(l.bond, 10);
      links.push({ a, b, label, bond: bond in BONDS ? bond : 'diger' });
    }
    return { people: people.slice(0, 12), links: links.filter((l) => [l.a, l.b].every((n) => people.findIndex((p) => p.name === n) < 12)) };
  }
  const m = boundary?.match(/^S(\d+)B(\d+)$/);
  const steps = arr(j.steps).flatMap((s): VisualStep[] => {
    const title = str(s.title, 80), text = str(s.text, 500);
    if (!text) return [];
    const season = int(s.season), episode = int(s.episode);
    if (m && season && (season > +m[1] || (season === +m[1] && (episode ?? 0) > +m[2]))) return [];
    const who = Array.isArray(s.who) ? [...new Set(s.who.flatMap((w) => known(w) ?? []))].slice(0, 5) : [];
    return [{ title, text, who, ...(season && episode ? { season, episode } : {}) }];
  }).slice(0, 12);
  if (!steps.length) return null;
  const used = new Set(steps.flatMap((s) => s.who));
  return { people: people.filter((p) => used.has(p.name)), steps };
}

/** Bilgi kartı, seslendirme ve eski sürümler için düz metin hâli. */
export function visualText(v: Visual): string {
  if (v.steps) return v.steps.map((s) => (s.title ? `${s.title}: ${s.text}` : s.text)).join('\n\n');
  const people = v.people.map((p) => (p.role ? `${p.name}: ${p.role}` : p.name)).join('\n');
  const links = (v.links ?? []).map((l) => `${l.a} ve ${l.b}: ${l.label}`).join('\n');
  return [people, links].filter(Boolean).join('\n\n');
}

const words = (s: string) => normalize(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Kişiyi TMDB kadrosunda bulur: önce karakter adı, birden çok aday varsa ya da ad tutmuyorsa oyuncu adı. */
export function findCast(p: VisualPerson, cast: CastMember[]): CastMember | undefined {
  const name = words(p.name);
  if (!name.length) return undefined;
  const actor = p.actor ? words(p.actor).join(' ') : '';
  const byActor = actor ? cast.filter((x) => words(x.name).join(' ') === actor) : [];
  const byRole = cast.filter((x) => x.characters.some((r) => { const w = words(r); return name.every((n) => w.includes(n)); }));
  if (byRole.length === 1) return byRole[0];
  return byRole.find((x) => byActor.includes(x)) ?? (byRole.length ? undefined : byActor[0]);
}

export interface Spot { name: string; x: number; y: number; center: boolean }
export const MAP = { w: 360, h: 440, max: 7 };

/** Haritadaki yerler: en çok bağı olan ortada, diğerleri birbirine bağlı olanlar yan yana gelecek biçimde çevresinde. */
export function layout(links: VisualLink[]): Spot[] {
  const near = new Map<string, Set<string>>();
  for (const { a, b } of links) for (const [x, y] of [[a, b], [b, a]]) near.set(x, (near.get(x) ?? new Set()).add(y));
  if (!near.size) return [];
  const center = [...near].reduce((m, e) => (e[1].size > m[1].size ? e : m))[0];
  const left = [...near.keys()].filter((n) => n !== center)
    .sort((a, b) => Number(near.get(b)!.has(center)) - Number(near.get(a)!.has(center)) || near.get(b)!.size - near.get(a)!.size).slice(0, MAP.max - 1);
  const ring: string[] = [];
  while (left.length) {
    const last = ring[ring.length - 1];
    const i = last ? left.findIndex((n) => near.get(last)!.has(n)) : 0;
    ring.push(...left.splice(Math.max(0, i), 1));
  }
  const cx = MAP.w / 2, cy = 200;
  const start = ring.length === 1 ? -90 : ring.length % 2 || ring.length === 6 ? -90 : -90 + 180 / ring.length;
  return [{ name: center, x: cx, y: cy, center: true }, ...ring.map((name, i) => {
    const t = ((start + (360 / ring.length) * i) * Math.PI) / 180;
    return { name, x: Math.round(cx + 122 * Math.cos(t)), y: Math.round(cy + 150 * Math.sin(t)), center: false };
  })];
}
