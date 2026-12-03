import { describe, expect, it } from 'vitest';
import { mapDetail, mapSearch } from './tmdb';

describe('TMDB', () => {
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
  it('film: yönetmen ve belgesel tespiti', () => {
    const d = mapDetail({ id: 9, title: 'X', runtime: 90, genres: [{ id: 99, name: 'Belgesel' }], credits: { crew: [{ name: 'Y', job: 'Director' }, { name: 'Z', job: 'Writer' }] } }, 'movie');
    expect(d).toMatchObject({ creator: 'Y', duration: 90, isDocumentary: true });
  });
});
