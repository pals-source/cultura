import { describe, expect, it } from 'vitest';
import { platformIcons, shortName } from './platforms';

describe('platform simgeleri', () => {
  it('kayıttaki adlardan logoyu bulur', () => {
    const r = platformIcons('Amazon Prime Video, Netflix');
    expect(r.map((p) => p.name)).toEqual(['Amazon Prime Video', 'Netflix']);
    expect(r.every((p) => p.logo)).toBe(true);
  });
  it('aynı platformun türevlerini tek simgede toplar', () => {
    expect(platformIcons('Amazon Prime Video, Amazon Prime Video with Ads')).toHaveLength(1);
  });
  it('logosu olmayan platform kısaltmayla gösterilir', () => {
    expect(platformIcons('puhutv')).toEqual([{ name: 'puhutv', logo: undefined }]);
    expect(['puhutv', 'TOD', 'TV+', 'NOW', 'NOW TV', 'Kanal D', 'TRT 1', 'Show TV'].map(shortName)).toEqual(['P', 'TOD', 'TV+', 'NOW', 'NOW', 'D', 'TRT1', 'SHOW']);
    expect(platformIcons(undefined)).toEqual([]);
  });
});
