import { describe, expect, it } from 'vitest';
import { activeTab } from './nav';

describe('seçili sekme', () => {
  it('içerik sayfası geldiği sekmede kalır', () => {
    expect(activeTab('/arsiv/a1', '/')).toBe('/');
    expect(activeTab('/arsiv/a1', '/kesfet')).toBe('/kesfet');
    expect(activeTab('/arsiv/a1')).toBe('/arsiv');
  });
  it('profil ve oradan açılan sayfalar açıldığı sekmede kalır', () => {
    for (const p of ['/profil', '/ayarlar/senkron', '/uyelikler', '/takvim']) {
      expect(activeTab(p, '/bilgi')).toBe('/bilgi');
      expect(activeTab(p)).toBe('/');
    }
  });
  it('diğer sayfalar kendi sekmesini seçer', () => {
    expect(activeTab('/', '/arsiv')).toBe('/');
    expect(activeTab('/arsiv', '/')).toBe('/arsiv');
    expect(activeTab('/ozetler/p1', '/')).toBe('/arsiv');
    expect(activeTab('/bilgi/x', '/')).toBe('/bilgi');
  });
});
