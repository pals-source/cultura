import type { BookEdition, Content, Episode } from '../db/types';
import { CONTENT_TYPES } from '../db/types';
import { epLabel } from '../db/content';

export type AskKind = 'summary' | 'explain' | 'characters' | 'ending' | 'ideas' | 'recommend' | 'free';

export const ASK_KINDS: Record<AskKind, { label: string; types?: Content['type'][]; text: (c: Content) => string }> = {
  explain: { label: 'Anlamadığım bir yer var', text: () => '' },
  summary: { label: 'Özetle', text: (c) => c.status === 'completed' ? 'Baştan sona özetler misin? Ayrıntılı anlat: önce hikâyenin genel gidişini, sonra önemli gelişmeleri sırayla ve nasıl bittiğini yaz.' : c.status === 'planned' ? 'Spoiler vermeden konusunu ve neden ilgi çekici olduğunu kısaca anlatır mısın?' : c.type === 'series' ? 'Kaldığım yere kadar olanları özetler misin? Ayrıntılı anlat: önce hikâyenin genel gidişini, sonra önemli gelişmeleri sırayla ve kimin şu an ne durumda olduğunu yaz. Son izlediğim bölümü ayrıca hatırlat.' : 'Kaldığım yere kadar olanları özetler misin? Ayrıntılı anlat: önce hikâyenin genel gidişini, sonra önemli gelişmeleri sırayla ve kimin şu an ne durumda olduğunu yaz.' },
  characters: { label: 'Kim kimdi?', types: ['book', 'film', 'series'], text: () => 'Ana karakterleri ve aralarındaki ilişkileri anlatır mısın? Her kişi için ayrı bir paragraf yaz: kim olduğu, kimlerle nasıl bir bağı olduğu ve başından geçen önemli olaylar.' },
  ending: { label: 'Finali açıkla', types: ['film', 'series', 'book', 'documentary'], text: () => 'Finali ve olası yorumlarını açıklar mısın? Farklı yorumları ayrı ayrı belirt.' },
  ideas: { label: 'Ana fikirler', types: ['book', 'article', 'podcast', 'documentary'], text: () => 'Ana fikirlerini ve önemli kavramlarını madde madde çıkarır mısın?' },
  recommend: { label: 'Bunun gibi başka ne var?', text: (c) => `Bunu sevdiysem başka ne ${c.type === 'book' ? 'okuyabilirim' : 'izleyebilirim'}? Kısa gerekçeleriyle 5 öneri ver.` },
  free: { label: 'Başka bir şey sor', text: () => '' },
};

/** Spoiler sınırı: kullanıcının içerikte nereye kadar geldiği. undefined = sınır yok (tamamlandı). */
export function boundaryOf(c: Content, ctx: { episodes?: Episode[]; watchedIds?: Set<string>; boundary?: Episode; editions?: BookEdition[] }): string | undefined {
  if (c.status === 'completed') return undefined;
  if (c.type === 'series') return ctx.boundary ? epLabel(ctx.boundary) : 'henüz hiç bölüm izlenmedi';
  if (c.type === 'book') {
    const e = ctx.editions?.find((x) => x.pagesTotal && x.pagesRead !== undefined);
    if (e) return `${e.pagesRead}/${e.pagesTotal}. sayfa`;
  }
  return `%${c.progress}`;
}

export function boundarySentence(c: Content, b: string | undefined): string {
  if (b === undefined) return 'Bu içeriği tamamladım; spoiler sınırı yok.';
  if (c.type === 'series') {
    if (b === 'henüz hiç bölüm izlenmedi') return 'Henüz hiç bölüm izlemedim. Konusu dışında olay örgüsüne dair hiçbir şey söyleme.';
    return `${b} dahil buraya kadar izledim. Sonraki bölümlerde olan HİÇBİR şeyi açıklama, ima da etme.`;
  }
  if (c.type === 'book') return `${b === `%${c.progress}` ? `Kitabın yaklaşık ${b}'ini` : `${b}`} okudum. Bu noktadan sonrasına dair hiçbir şey açıklama.`;
  return `Yaklaşık ${b} kısmına kadar geldim. Sonrasına dair hiçbir şey açıklama.`;
}

export function buildPrompt(c: Content, question: string, boundary: string | undefined, notes?: string): string {
  const info = [
    `Tür: ${CONTENT_TYPES[c.type]}`,
    `Başlık: ${c.title}`,
    c.creator && `${c.type === 'book' || c.type === 'article' ? 'Yazar' : c.type === 'podcast' ? 'Sunucu' : 'Yapımcı/Yönetmen'}: ${c.creator}`,
    c.year && `Yıl: ${c.year}`,
    c.originalTitle && `Özgün adı: ${c.originalTitle}`,
  ].filter(Boolean).join('\n');
  return [
    'Aşağıdaki içerik hakkında bir sorum var.',
    '',
    info,
    '',
    `Spoiler sınırı: ${boundarySentence(c, boundary)}`,
    notes ? `\nKendi notlarım:\n${notes}` : '',
    '',
    `Sorum: ${question.trim()}`,
    '',
    'Kurallar: Türkçe cevap ver. Emin olmadığın ya da bilmediğin olay örgüsü ayrıntılarını uydurma, "emin değilim" de. Net ve anlaşılır yaz.',
  ].join('\n').replace(/\n{3,}/g, '\n\n');
}

export const chatgptUrl = (p: string) => `https://chatgpt.com/?q=${encodeURIComponent(p)}`;
export const claudeUrl = (p: string) => `https://claude.ai/new?q=${encodeURIComponent(p)}`;

/** İçeriğin türüne ve nereye kadar gelindiğine uygun sorular. Bitmemiş içerikte final sorulmaz. */
export function kindsFor(c: Content): AskKind[] {
  const order: AskKind[] = ['explain', 'summary', 'characters', 'ideas', 'ending', 'recommend', 'free'];
  return order.filter((k) => (!ASK_KINDS[k].types || ASK_KINDS[k].types.includes(c.type))
    && !(k === 'ending' && c.status !== 'completed') && !(c.status === 'planned' && (k === 'explain' || k === 'characters')));
}

export function summaryLabel(c: Content) {
  return c.status === 'completed' ? 'Baştan sona özetle' : c.status === 'planned' ? 'Spoilersız tanıt' : 'Kaldığım yere kadar özetle';
}

/** "Anlamadığım yer" sorusunu, yeri belliyse onunla birlikte kurar. */
export function explainQuestion(text: string, where?: string) {
  return `${where ? `${where}: ` : ''}Şunu anlamadım: ${text.trim()}\nNe olduğunu ve neden önemli olduğunu basitçe açıklar mısın?`;
}

/** Spoiler sınırının kullanıcıya gösterilen hâli. */
export function boundaryNote(c: Content, b: string | undefined): string {
  if (b === undefined) return 'Bunu bitirdiğin için cevap sonunu da anlatabilir.';
  if (c.type === 'series') {
    const m = b.match(/^S(\d+)B(\d+)$/);
    return m ? `${Number(m[1])}. sezon ${Number(m[2])}. bölümden sonrasını anlatmaması istenir.` : 'Henüz izlemediğin için yalnızca konusundan söz etmesi istenir.';
  }
  return b === '%0' ? 'Henüz başlamadığın için olayları açık etmemesi istenir.' : `Kaldığın yerden (${b.replace('. sayfa', ' sayfa')}) sonrasını anlatmaması istenir.`;
}
