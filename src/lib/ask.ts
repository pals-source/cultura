import type { BookEdition, Content, Episode } from '../db/types';
import { CONTENT_TYPES } from '../db/types';
import { epLabel } from '../db/content';

export type AskKind = 'summary' | 'characters' | 'ending' | 'ideas' | 'recommend' | 'free';

export const ASK_KINDS: Record<AskKind, { label: string; types?: Content['type'][]; text: (c: Content) => string }> = {
  summary: { label: 'Özet', text: (c) => c.type === 'series' ? 'İzlediğim son bölümün kısa bir özetini çıkarır mısın? Önceki bölümlerle bağlantısını da hatırlat.' : 'Şu ana kadarki kısmın kısa bir özetini çıkarır mısın?' },
  characters: { label: 'Karakterler', types: ['book', 'film', 'series'], text: () => 'Ana karakterleri ve aralarındaki ilişkileri kısaca anlatır mısın?' },
  ending: { label: 'Final açıklaması', types: ['film', 'series', 'book', 'documentary'], text: () => 'Finali ve olası yorumlarını açıklar mısın? Farklı yorumları ayrı ayrı belirt.' },
  ideas: { label: 'Ana fikirler', types: ['book', 'article', 'podcast', 'documentary'], text: () => 'Ana fikirlerini ve önemli kavramlarını madde madde çıkarır mısın?' },
  recommend: { label: 'Benzer öneriler', text: (c) => `Bunu sevdiysem başka ne ${c.type === 'book' ? 'okuyabilirim' : 'izleyebilirim'}? Kısa gerekçeleriyle 5 öneri ver.` },
  free: { label: 'Serbest soru', text: () => '' },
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
    c.notes?.startsWith('Orijinal adı:') ? c.notes.split('\n')[0] : undefined,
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
    'Kurallar: Türkçe cevap ver. Emin olmadığın ya da bilmediğin olay örgüsü ayrıntılarını uydurma, "emin değilim" de. Mümkünse kaynak belirt. Kısa ve net ol.',
  ].join('\n').replace(/\n{3,}/g, '\n\n');
}

export const chatgptUrl = (p: string) => `https://chatgpt.com/?q=${encodeURIComponent(p)}`;
export const claudeUrl = (p: string) => `https://claude.ai/new?q=${encodeURIComponent(p)}`;
