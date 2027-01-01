import type { IconName } from './components/Icon';

export const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Bugün', icon: 'today' },
  { to: '/kesfet', label: 'Keşfet', icon: 'compass' },
  { to: '/ozetler', label: 'Özetler', icon: 'episodes' },
  { to: '/arsiv', label: 'Arşiv', icon: 'library' },
  { to: '/bilgi', label: 'Bilgi', icon: 'bulb' },
];
/** Ayarlar burada değil; ana sekmelerin sağ üstündeki profil halkasından açılır. Telefonda Bugün sayfasının altında, geniş ekranda yan menüde durur. */
export const MORE: { to: string; label: string; icon: IconName; tone: string }[] = [
  { to: '/takvim', label: 'Takvim', icon: 'calendar', tone: 'red' },
  { to: '/uyelikler', label: 'Üyelikler', icon: 'card', tone: 'blue' },
  { to: '/istatistik', label: 'İstatistik', icon: 'chart', tone: 'orange' },
  { to: '/yol', label: 'Yol modu', icon: 'headphones', tone: 'purple' },
];

/** Seçili sekme. İçerik sayfası (/arsiv/:id) ve Ayarlar açıldıkları sekmede kalır; önceki sekme bilinmiyorsa Arşiv ve Bugün'dür. */
export function activeTab(pathname: string, previous?: string): string {
  const root = '/' + (pathname.split('/')[1] ?? '');
  if (root === '/ayarlar') return previous ?? '/';
  return root === '/arsiv' && /^\/arsiv\/[^/]+/.test(pathname) ? previous ?? root : root;
}
