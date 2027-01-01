import { describe, expect, it } from 'vitest';
import { groupItems } from '../../api/trends';
import { oembedFor } from '../../api/post';
import { pickBook } from './extras';
import { guessTitles, isInstagram, parsePost, youtubeOf } from './post';
import { bestMatch, SEED } from './trends';

describe('gönderiden öneri', () => {
  it('liste ve tırnaktan başlık çıkarır', () => {
    expect(guessTitles('Bu kış izleyin:\n1. Parasite (2019)\n2) Dark - Netflix\n🎬 Past Lives\n• Kürk Mantolu Madonna: çok iyi\nBir de "Körlük" #booktok')).toEqual(['Körlük', 'Parasite', 'Dark', 'Past Lives', 'Kürk Mantolu Madonna']);
  });
  it('düz cümleyi başlık sanmaz', () => { expect(guessTitles('Bugün hava çok güzel')).toEqual([]); });
  it('AI cevabını doğrular', () => {
    expect(parsePost('İşte: ```json\n{"summary":"Kış filmleri.","items":[{"type":"film","title":"Dune","year":"2021"},{"type":"film","title":"DUNE","year":2021},{"type":"oyun","title":"X"},{"title":"Y"}]}\n```'))
      .toEqual({ summary: 'Kış filmleri.', items: [{ type: 'film', title: 'Dune', year: 2021 }] });
    expect(parsePost('[{"type":"book","title":"Körlük"}]')?.items).toHaveLength(1);
    expect(parsePost('{"summary":"Yemek tarifi","items":[]}')).toEqual({ summary: 'Yemek tarifi', items: [] });
    expect(parsePost('yok')).toBeNull();
  });
  it('bağlantı türünü tanır', () => {
    const w = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
    for (const u of ['https://youtu.be/dQw4w9WgXcQ?si=a', 'https://m.youtube.com/watch?app=x&v=dQw4w9WgXcQ&t=3', 'https://youtube.com/shorts/dQw4w9WgXcQ?feature=share']) expect(youtubeOf(`Bak ${u}`)).toBe(w);
    for (const u of ['https://youtube.com/@kanal', 'https://youtube.com.evil.io/watch?v=dQw4w9WgXcQ', 'metin']) expect(youtubeOf(u)).toBeNull();
    expect(isInstagram('https://www.instagram.com/reel/abc/')).toBe(true);
    expect(isInstagram('https://notinstagram.com/reel/abc/')).toBe(false);
  });
  it('yalnızca bilinen sitelere gider', () => {
    expect(oembedFor('https://vm.tiktok.com/abc')).toContain('https://www.tiktok.com/oembed');
    expect(oembedFor('https://youtu.be/x')).toContain('https://www.youtube.com/oembed');
    for (const u of ['http://169.254.169.254/', 'https://youtube.com.evil.io/', 'https://instagram.com/p/1', 'x']) expect(oembedFor(u)).toBeNull();
  });
});

describe('eşleştirme', () => {
  const hits = [{ title: 'Lanterns', year: 2010 }, { title: 'Fenerler', originalTitle: 'Lanterns', year: 2026 }];
  it('yıl tutmazsa başka yapımı göstermez', () => {
    expect(bestMatch({ title: 'Lanterns', year: 2026 }, hits)?.title).toBe('Fenerler');
    expect(bestMatch({ title: 'Lanterns', year: 1990 }, hits)).toBeUndefined();
    expect(bestMatch({ title: 'Lantern' }, hits)).toBeUndefined();
  });
  it('kitapta Türkçe açıklamayı seçer', () => {
    expect(pickBook([{ volumeInfo: { title: 'Körlük', description: 'EN', language: 'en' } }, { volumeInfo: { title: 'Körlük', description: '<p>TR</p>', language: 'tr' } }, { volumeInfo: { title: 'Başka' } }], 'körlük')?.description).toBe('TR');
    expect(pickBook([{ volumeInfo: { title: 'Başka', description: 'x' } }], 'Körlük')).toBeUndefined();
  });
});

describe('sosyal liste', () => {
  it('kaynaksız listeyi reddeder', () => {
    const raw = '[{"type":"book","title":"A"}]';
    expect(groupItems(raw, [], 'x')).toBeNull();
    expect(groupItems(raw, [{ title: 's', url: 'https://s' }], 'x')?.groups).toHaveLength(1);
  });
  it('hazır listede her grubun kaynağı var', () => { for (const g of SEED.groups) expect(g.source.url).toMatch(/^https:/); });
});
