import { describe, expect, it } from 'vitest';
import { joinEpisodes, parseEpisodes, parsePlot, withSources } from './sources';
import { castIn, mapCast } from './tmdb';

const ep = (n2: string, title: string, sum: string) => `{{Episode list/sublist|X\n | EpisodeNumber = 11\n${n2 ? ` | EpisodeNumber2 = ${n2}\n` : ''} | Title = ${title}\n | WrittenBy = {{StoryTeleplay|s=A|t=B}}\n | OriginalAirDate = {{Start date|2026|9|17}}\n | ShortSummary = ${sum}\n | LineColor = 223344\n}}`;
const page = `{{Infobox television | name = X }}
== Episodes ==
{{Series overview}}
=== Season 1 (2025) ===
{{Episode table |episodes=
${ep('1', 'Bir', "''Harry'' meets [[Conrad Harrigan|Conrad]].<ref name=\"a\">{{cite web|title=x}}</ref> They talk{{snd}}a lot.")}
${ep('2', 'İki', 'Second.')}
}}
=== Season 2 (2026) ===
{{Episode table |episodes=
${ep('1–2', 'Çift', 'Double.')}
${ep('', 'Üç', 'Third.')}
${ep('4', 'Özetsiz', '')}
}}
=== Specials ===
${ep('1', 'Özel', 'Special.')}
== Reception ==
Good.`;

describe('kaynak bilgi', () => {
  it('Vikipedi bölüm tablosunu sezonuyla okur', () => {
    expect(parseEpisodes(page)).toEqual([
      { season: 1, number: 1, title: 'Bir', text: 'Harry meets Conrad. They talk a lot.' },
      { season: 1, number: 2, title: 'İki', text: 'Second.' },
      { season: 2, number: 2, title: 'Çift', text: 'Double.' },
      { season: 2, number: 3, title: 'Üç', text: 'Third.' },
    ]);
    expect(parseEpisodes(page, 7).every((e) => e.season === 7)).toBe(true);
  });
  it('kaldığı yerden sonrasını göndermez, sığmazsa eskileri bırakır', () => {
    const t = joinEpisodes(parseEpisodes(page), { season: 2, number: 2 });
    expect(t).toContain('2. sezon 2. bölüm (Çift): Double.');
    expect(t).not.toContain('Third');
    const long = Array.from({ length: 10 }, (_, i) => ({ season: 1, number: i + 1, text: 'x'.repeat(9000) }));
    expect(joinEpisodes(long, { season: 1, number: 9 }).match(/\d+\. bölüm/g)).toEqual(['6. bölüm', '7. bölüm', '8. bölüm', '9. bölüm']);
  });
  it('film konusunu alır, kaynaksız soruyu değiştirmez', () => {
    const plot = `Lead.\n== Plot ==\n${'[[A|Adam]] gider. '.repeat(20)}\n\n=== Son ===\nBiter.\n== Cast ==\nKadro`;
    expect(parsePlot(plot)).toMatch(/^Adam gider\.[\s\S]*Biter\.$/);
    expect(parsePlot('== Cast ==\nx')).toBeUndefined();
    expect(withSources('soru', { text: '', names: [] })).toBe('soru');
  });
  it('cevapta geçen kişilerin fotoğraflarını sırayla bulur', () => {
    const cast = mapCast({ cast: [['Tom Hardy', 'Harry Da Souza'], ['Pierce Brosnan', 'Conrad Harrigan'], ['Helen Mirren', 'Maeve Harrigan'], ['A', 'Jan One'], ['B', 'Jan Two'], ['V', 'Conrad (voice)']].map(([name, character], order) => ({ name, character, order, profile_path: '/p.jpg' })) });
    expect(castIn("Conrad Harrigan aile reisi. Harry'nin eşi Jan Two.", cast).map((p) => p.name)).toEqual(['Pierce Brosnan', 'Tom Hardy', 'B']);
    expect(castIn('Kimse yok', cast)).toEqual([]);
  });
});
