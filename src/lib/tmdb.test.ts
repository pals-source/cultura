import { describe, expect, it } from 'vitest';
import { mapChannels, mapDetail, mapSearch, mapStreams, mediaLinks, rankHits, spellings, withApple } from './tmdb';

describe('TMDB', () => {
  it('Türkçe harfsiz ve ayrı yazımları da arar', () => {
    expect(spellings('yeralti')).toEqual(['yeralti', 'yeraltı']);
    expect(spellings('Yeraltı')).toEqual(['Yeraltı']);
    expect(spellings('yer alti')).toEqual(['yer alti', 'yer altı', 'yeraltı']);
    expect(spellings('Leyla')).toEqual(['Leyla']);
  });
  it('aynı adlılarda çok bilinen önce gelir', () => {
    const h = (tmdbId: number, year: number, popularity: number) => ({ tmdbId, kind: 'movie' as const, title: 'Inception', year, popularity });
    expect(rankHits('inception', [h(1, 2024, 0.1), h(2, 2010, 90)]).map((x) => x.tmdbId)).toEqual([2, 1]);
  });
  it('IMDb ve TMDB bağlantılarını tanır', () => {
    expect(mediaLinks('https://www.imdb.com/title/tt3921314/?ref_=ext_shr_lnk https://m.imdb.com/title/tt0430377/')).toEqual(['tt3921314', 'tt0430377']);
    expect(mediaLinks('https://www.themoviedb.org/tv/309328-yeralti')).toEqual(['tv/309328']);
    expect(mediaLinks('https://youtu.be/DZTgLBZ9Zuc')).toEqual([]);
  });
  it('adı tam tutan yapım, yenisi önce, en üstte', () => {
    const h = (tmdbId: number, title: string, year: number, originalTitle?: string) => ({ tmdbId, kind: 'tv' as const, title, year, originalTitle });
    const r = rankHits('yer alti', [h(1, 'Başka', 2020), h(2, 'Yeraltı Günlükleri', 2021), h(3, 'Yeraltı', 2012), h(4, 'Underground', 2026, 'Yeraltı')]);
    expect(r.map((x) => x.tmdbId)).toEqual([4, 3, 2, 1]);
  });
  it('arama sonuçlarını çevirir', () => {
    const r = mapSearch({ results: [
      { id: 1, media_type: 'movie', title: 'Babam ve Oğlum', release_date: '2005-11-18', poster_path: '/a.jpg' },
      { id: 2, media_type: 'person', name: 'X' },
      { id: 3, media_type: 'tv', name: 'Leyla ile Mecnun', first_air_date: '2011-02-04' },
    ] });
    expect(r.map((x) => [x.kind, x.year])).toEqual([['movie', 2005], ['tv', 2011]]);
    expect(r[0].poster).toBe('https://image.tmdb.org/t/p/w342/a.jpg');
  });
  it('dizi ayrıntısı: yaratıcı, sezonlar, TR platformları', () => {
    const d = mapDetail({
      id: 3, name: 'Leyla ile Mecnun', first_air_date: '2011-02-04', episode_run_time: [45],
      genres: [{ id: 35, name: 'Komedi' }], created_by: [{ name: 'Burak Aksak' }],
      seasons: [{ season_number: 0, episode_count: 2 }, { season_number: 1, episode_count: 34 }, { season_number: 2, episode_count: 37 }],
      credits: { cast: [{ name: 'B', order: 1 }, { name: 'A', order: 0 }] },
      'watch/providers': { results: { TR: { flatrate: [{ provider_name: 'Netflix' }], ads: [{ provider_name: 'puhutv' }] }, US: { flatrate: [{ provider_name: 'Hulu' }] } } },
    }, 'tv');
    expect(d).toMatchObject({ creator: 'Burak Aksak', cast: 'A, B', duration: 45, providers: ['Netflix', 'puhutv'], tmdbId: 'tv/3' });
    expect(d.seasons).toEqual([{ season: 1, episodes: 34 }, { season: 2, episodes: 37 }]);
  });
  it('platform logoları: TR, türevler tek platform sayılır', () => {
    const r = mapStreams({ results: {
      TR: {
        flatrate: [
          { provider_name: 'HBO Max Amazon Channel', logo_path: '/hc.jpg', display_priority: 1 },
          { provider_name: 'HBO Max', logo_path: '/h.jpg', display_priority: 9 },
          { provider_name: 'Amazon Prime Video', logo_path: '/p.jpg', display_priority: 2 },
        ],
        ads: [{ provider_name: 'Amazon Prime Video with Ads', logo_path: '/pa.jpg' }, { provider_name: 'Logosuz', logo_path: null }],
      },
      US: { flatrate: [{ provider_name: 'Hulu', logo_path: '/u.jpg' }] },
    } });
    expect(r).toEqual([
      { name: 'Amazon Prime Video', logo: 'https://image.tmdb.org/t/p/w92/p.jpg' },
      { name: 'HBO Max', logo: 'https://image.tmdb.org/t/p/w92/h.jpg' },
    ]);
    expect(mapStreams({ results: {} })).toEqual([]);
  });
  it('kanal yalnızca Türk dizisinde gösterilir', () => {
    expect(mapChannels({ origin_country: ['TR'], networks: [{ name: 'NOW', origin_country: 'TR' }] })).toEqual([{ name: 'NOW' }]);
    expect(mapChannels({ origin_country: ['US'], networks: [{ name: 'HBO', origin_country: 'US' }] })).toEqual([]);
  });
  it('Apple yapımında Türkiye listesinde olmasa da Apple TV çıkar', () => {
    const tvPlus = { name: 'TV+', logo: 'x' };
    expect(withApple({ networks: [{ name: 'Apple TV' }] }, [tvPlus])).toEqual([{ name: 'Apple TV' }, tvPlus]);
    expect(withApple({ networks: [{ name: 'Apple TV+' }] }, [{ name: 'Apple TV+', logo: 'y' }])).toHaveLength(1);
    expect(withApple({ production_companies: [{ name: 'Apple Studios' }] }, [])).toEqual([{ name: 'Apple TV' }]);
    expect(withApple({ networks: [{ name: 'HBO' }], production_companies: [{ name: 'Apple Corps' }] }, [tvPlus])).toEqual([tvPlus]);
    expect(mapDetail({ id: 1, name: 'Silo', networks: [{ name: 'Apple TV' }], 'watch/providers': { results: { TR: { flatrate: [{ provider_name: 'TV+' }] } } } }, 'tv').providers).toEqual(['Apple TV', 'TV+']);
  });
  it('film: yönetmen ve belgesel tespiti', () => {
    const d = mapDetail({ id: 9, title: 'X', runtime: 90, genres: [{ id: 99, name: 'Belgesel' }], credits: { crew: [{ name: 'Y', job: 'Director' }, { name: 'Z', job: 'Writer' }] } }, 'movie');
    expect(d).toMatchObject({ creator: 'Y', duration: 90, isDocumentary: true });
  });
});

import { firstUnwatchedAired, hasUnwatchedAired } from './tmdb';
describe('yeni bölüm tespiti', () => {
  const eps = [1, 2, 3].map((n) => ({ id: `1-${n}`, season: 1, number: n })).concat([1, 2].map((n) => ({ id: `2-${n}`, season: 2, number: n })));
  it('yayınlanan ama izlenmeyen bölümü bulur, yayınlanmamışları saymaz', () => {
    const st = { eps, watched: new Set(['1-1', '1-2', '1-3']) };
    expect(hasUnwatchedAired(st, { date: '2026-12-01', season: 2, episode: 1 })).toBe(true);
    expect(firstUnwatchedAired(st, { date: '2026-12-01', season: 2, episode: 1 })?.id).toBe('2-1');
    expect(hasUnwatchedAired(st, { date: '2026-01-01', season: 1, episode: 3 })).toBe(false);
    expect(hasUnwatchedAired({ eps, watched: new Set() }, { date: 'x', season: 2, episode: 2 })).toBe(false);
  });
  it('mapDetail yayın bilgisini çıkarır', () => {
    const d = mapDetail({ id: 1, name: 'X', status: 'Returning Series', next_episode_to_air: { air_date: '2026-12-20', season_number: 3, episode_number: 1 }, last_episode_to_air: { air_date: '2025-05-01', season_number: 2, episode_number: 8 } }, 'tv');
    expect(d.airing).toMatchObject({ status: 'Returning Series', next: { date: '2026-12-20', season: 3, episode: 1 }, lastAired: { season: 2, episode: 8 } });
  });
});
