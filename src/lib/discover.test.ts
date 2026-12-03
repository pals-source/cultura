import { describe, expect, it } from 'vitest';
import { dayTitle, parseSection, pick, plain } from './discover';

const W = `'''3 Aralık''', [[Gregoryen takvim]]e göre yılın 337. günüdür.
== Olaylar ==
* [[1818]] - [[Illinois]], [[ABD]]'nin 21. eyaleti oldu.
* [[1967]] - [[Cape Town]]'da ilk [[kalp nakli]] ameliyatı yapıldı.<ref>{{web kaynağı|url=x}}</ref>
* [[1984]] - [[Bhopal felaketi]]: Hindistan'da kimyasal sızıntı.
== Doğumlar ==
* [[1857]] - [[Joseph Conrad]], Polonya asıllı İngiliz yazar (ö. [[1924]])
== Ölümler ==
* [[1894]] - [[Robert Louis Stevenson]], İskoç yazar`;

describe('keşif', () => {
  it('Vikipedi gün sayfasını ayrıştırır', () => {
    const ev = parseSection(W, /^Olaylar/);
    expect(ev.map((e) => e.year)).toEqual(['1818', '1967', '1984']);
    expect(ev[1].text).toBe("Cape Town'da ilk kalp nakli ameliyatı yapıldı.");
    expect(parseSection(W, /^Doğumlar/)[0].text).toContain('Joseph Conrad');
  });
  it('yardımcılar', () => {
    expect(dayTitle(new Date(2026, 11, 3))).toBe('3 Aralık');
    expect(plain("[[a|B]] ''c''")).toBe('B c');
    expect(pick([1, 2, 3, 4, 5], 2, 'x')).toEqual(pick([1, 2, 3, 4, 5], 2, 'x'));
  });
});
