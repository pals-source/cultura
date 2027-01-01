import type { IconName } from './components/Icon';

export const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Bugün', icon: 'today' },
  { to: '/kesfet', label: 'Keşfet', icon: 'compass' },
  { to: '/arsiv', label: 'Arşiv', icon: 'library' },
  { to: '/bilgi', label: 'Bilgi', icon: 'bulb' },
];
/** Telefonda Bugün sayfasının altında, geniş ekranda yan menüde durur. */
export const MORE: { to: string; label: string; icon: IconName; tone: string }[] = [
  { to: '/takvim', label: 'Takvim', icon: 'calendar', tone: 'red' },
  { to: '/uyelikler', label: 'Üyelikler', icon: 'card', tone: 'blue' },
  { to: '/istatistik', label: 'İstatistik', icon: 'chart', tone: 'orange' },
  { to: '/yol', label: 'Yol modu', icon: 'headphones', tone: 'purple' },
  { to: '/ayarlar', label: 'Ayarlar', icon: 'gear', tone: 'gray' },
];

/** Seçili sekme. Özetler Arşiv'in içindedir. İçerik sayfası (/arsiv/:id) kendi sekmesini değiştirmez; önceki sekme bilinmiyorsa Arşiv'dir. */
export function activeTab(pathname: string, previous?: string): string {
  const root = '/' + (pathname.split('/')[1] ?? '');
  if (root === '/ozetler') return '/arsiv';
  return root === '/arsiv' && /^\/arsiv\/[^/]+/.test(pathname) ? previous ?? root : root;
}
