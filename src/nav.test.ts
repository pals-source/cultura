import { describe, expect, it } from 'vitest';
import { activeTab } from './nav';

describe('seçili sekme', () => {
  it('içerik sayfası geldiği sekmede kalır', () => {
    expect(activeTab('/arsiv/a1', '/')).toBe('/');
    expect(activeTab('/arsiv/a1', '/kesfet')).toBe('/kesfet');
    expect(activeTab('/arsiv/a1')).toBe('/arsiv');
  });
  it('Ayarlar açıldığı sekmede kalır', () => {
    expect(activeTab('/ayarlar', '/bilgi')).toBe('/bilgi');
    expect(activeTab('/ayarlar')).toBe('/');
  });
  it('diğer sayfalar kendi sekmesini seçer', () => {
    expect(activeTab('/', '/arsiv')).toBe('/');
    expect(activeTab('/arsiv', '/')).toBe('/arsiv');
    expect(activeTab('/bilgi/x', '/')).toBe('/bilgi');
  });
});
