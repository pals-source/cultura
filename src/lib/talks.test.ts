import { describe, expect, it, vi } from 'vitest';
import type { Post } from '../db/types';
import { freshEpisodes, toFollows } from './follows';
import { chapterUrl, formatMinutes, isTalk, matchTalk, toDetail, toMinutes, topicsOf } from './talks';
import { fromSaved, unsent } from './posts';
import { parsePost } from './post';
import { podcastUrl } from '../../api/_lib/links';

vi.mock('./server', () => ({ callFollows: vi.fn(), Offline: class extends Error {} }));
const yt: Post = { id: '1', source: 'youtube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', createdAt: '', updatedAt: '' };

describe('özet ayrıntıları', () => {
  it('bozuk alanları atar', () => {
    expect(toDetail({ points: ['a', 3, ' '], chapters: [{ title: 'Giriş', time: '00:41' }, { title: 'X', time: 'yok' }, { time: '1:00' }], facts: [{ label: 'K' }], view: { stance: '' } }))
      .toEqual({ points: ['a'], chapters: [{ title: 'Giriş', time: '00:41' }, { title: 'X' }] });
    expect(toDetail({ points: 'x', facts: null })).toBeUndefined();
    expect(parsePost('{"summary":"Ö","topic":"Tarih","tips":["t"],"items":[]}')).toMatchObject({ topic: 'Tarih', detail: { tips: ['t'] } });
  });
  it('süre ve bölüm bağlantısı', () => {
    expect(['32 dakika', '28:10', '1:02:30', '1 saat 5 dk', 'kısa', null].map(toMinutes)).toEqual([32, 28, 63, 65, undefined, undefined]);
    expect([formatMinutes(45), formatMinutes(60), formatMinutes(65)]).toEqual(['45 dk', '1 sa', '1 sa 5 dk']);
    expect(chapterUrl(yt, { time: '1:02:30', title: 'x' })).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3750s');
    expect(chapterUrl({ ...yt, url: 'https://podcasts.apple.com/tr/podcast/a/id1?i=2' }, { time: '1:00', title: 'x' })).toBeUndefined();
  });
  it('bölümlerin içinde de arar', () => {
    const p = { ...yt, topic: 'Tarih', detail: { chapters: [{ title: 'Giriş', summary: 'Çatalhöyük' }] } };
    expect(matchTalk('catalhoyuk', p)).toBe(true);
    expect(topicsOf([p, yt, { ...p, topic: 'Bilim' }, p])).toEqual([['Tarih', 2], ['Bilim', 1]]);
  });
});

it('podcast bölümünün bağlantısını tanır', () => {
  expect(podcastUrl('https://podcasts.apple.com/tr/podcast/ad/id15?i=99&uo=4')).toBe('https://podcasts.apple.com/tr/podcast/ad/id15?i=99');
  expect(podcastUrl('https://open.spotify.com/intl-tr/episode/4rOoJ6Egrf8K2IrywzwOMk?si=x')).toBe('https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk');
  for (const u of ['https://podcasts.apple.com/tr/podcast/ad/id15', 'https://open.spotify.com/show/4rO', 'https://podcasts.apple.com.evil.io/id1?i=2', 'x']) expect(podcastUrl(u)).toBeNull();
});

it('Kaydet’teki özet bütün bölümleriyle gelir; gezi videosu bölüme girmez', () => {
  const row = { id: 'a', title: 'T', summary: 'Ö', source_url: 'https://podcasts.apple.com/tr/podcast/ad/id15?i=99', created_at: '2026-12-01T10:00:00Z', works: [], kind: 'egitim', author: 'Kanal', subcategory: 'Tarih', duration: '32 dakika', steps: ['bir'], tips: ['iki'], chapters: [{ time: '00:10', title: 'G' }], facts: [], viewpoint: null };
  const [p, trip] = fromSaved([row, { ...row, id: 'b', kind: 'mekan' }]);
  expect(p).toMatchObject({ channel: 'Kanal', topic: 'Tarih', minutes: 32, detail: { points: ['bir'], tips: ['iki'], chapters: [{ time: '00:10', title: 'G' }] } });
  expect([isTalk(p), isTalk(trip)]).toEqual([true, false]);
  // Kaydet'ten gelen geri gitmez, burada özetlenen podcast gider
  expect(unsent([p, { ...p, id: 'x' }]).map((x) => x.id)).toEqual(['x']);
});

it('özetlenmiş ya da eski bölüm yeniler arasında görünmez', () => {
  const v = (id: string, o: object = {}) => ({ id, channel_ref: 'c', title: id, video_id: '1', url: `https://podcasts.apple.com/tr/podcast/${id}/id15?i=${id.length}`, status: 'yeni', published_at: `2026-12-0${id.length}`, ...o });
  const f = toFollows({ channels: [{ id: 'c', title: 'K', platform: 'podcast', thumbnail: 'javascript:x' }, null], videos: [v('a'), v('bb'), v('ccc', { status: 'eski' }), v('dddd', { channel_ref: 'yok' }), v('eeeee', { url: 'javascript:x' })] });
  expect(f.channels).toEqual([{ id: 'c', title: 'K', platform: 'podcast' }]);
  expect(f.episodes.map((e) => e.id)).toEqual(['ccc', 'bb', 'a']);
  const have: Post = { ...yt, source: 'podcast', url: 'https://podcasts.apple.com/us/podcast/baska-ad/id15?i=2' };
  expect(freshEpisodes(f, [have]).map((e) => e.id)).toEqual(['a']);
});
