import { aiKey, AiError, gemini } from './_lib/ai.js';
import { authorize, cors, json, readState, writeState } from './_lib/common.js';

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

const WEEK = 7 * 864e5;
const PLACES = [
  { id: 'film', type: 'film', title: 'Herkesin konuştuğu filmler' },
  { id: 'series', type: 'series', title: 'Herkesin konuştuğu diziler' },
  { id: 'book', type: 'book', title: 'Elden ele dolaşan kitaplar' },
];

interface Item { type: string; title: string; local?: string; creator?: string; year?: number; why?: string }
export function groupItems(raw: string, sources: { title: string; url: string }[], at: string) {
  const m = raw.match(/\[[\s\S]*\]/);
  let arr: Item[] = [];
  try { arr = m ? JSON.parse(m[0]) : []; } catch { arr = []; }
  // Kaynağı olmayan liste gösterilmez: arama yapılmamışsa AI eski bilgisinden yazmış demektir
  if (!Array.isArray(arr) || !sources.length) return null;
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 240) : undefined);
  const groups = PLACES.map((p) => ({
    id: p.id, title: p.title, place: 'Sosyal medya',
    source: { name: `Google araması: ${sources[0].title}${sources.length > 1 ? ` ve ${sources.length - 1} kaynak daha` : ''}`, url: sources[0].url },
    items: arr.filter((x) => x?.type === p.type && s(x.title)).slice(0, 8)
      .map((x) => ({ type: p.type, title: s(x.title)!, local: s(x.local), creator: s(x.creator), year: Number(x.year) > 1800 ? Number(x.year) : undefined, why: s(x.why) })),
  })).filter((g) => g.items.length);
  return groups.length ? { at, groups } : null;
}

/** Haftada bir, Google aramalı Gemini ile sosyal medyada konuşulan yapımları derler. Sonuç bütün cihazlar için saklanır. */
export async function POST(req: Request) {
  if (!(await authorize(req))) return json(req, { error: 'Yetkisiz. Uygulamada senkronun bağlı olması gerekiyor.' }, 401);
  const { force } = (await req.json().catch(() => ({}))) as { force?: boolean };
  try {
    const old = (await readState()).trends;
    const age = old ? Date.now() - Date.parse(old.at) : Infinity;
    if (old && age < (force ? 3600_000 : WEEK)) return json(req, old);
    const key = await aiKey();
    if (!key) return json(req, { error: 'Listeyi yenilemek için Ayarlar → Yapay zekâ bölümünü aç.' }, 400);
    const now = new Date();
    const month = now.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
    const { answer, sources } = await gemini(key, {
      system: 'Yalnızca web aramasında bulduğun güncel bilgiye dayan. Uydurma. Cevabın yalnızca geçerli bir JSON dizi olsun.',
      prompt: `${month} itibarıyla sosyal medyada (TikTok/BookTok, Instagram, X, YouTube, Letterboxd, Ekşi Sözlük) en çok konuşulan ve önerilen 6 film, 6 dizi ve 6 kitabı webde ara. Türkiye'de konuşulanlara da yer ver. ` +
        'Biçim: [{"type":"film|series|book","title":"özgün ad","local":"Türkçe ad","creator":"yönetmen ya da yazar","year":2026,"why":"nerede ve neden konuşulduğu, tek kısa Türkçe cümle, spoilersız"}]',
      search: true, models: ['gemini-2.5-flash', 'gemini-2.5-flash-lite'], // ücretsiz katmanda arama yalnızca bunlarda var
    });
    const next = groupItems(answer, sources, now.toISOString());
    if (!next) return json(req, { error: 'Bu kez güvenilir bir liste çıkmadı, eldeki liste duruyor.' }, 502);
    await writeState({ ...(await readState()), trends: next });
    return json(req, next);
  } catch (e) {
    return json(req, { error: (e as Error).message }, e instanceof AiError ? e.status : 500);
  }
}
