import type { IconName } from './components/Icon';

export const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Bugün', icon: 'today' },
  { to: '/kesfet', label: 'Keşfet', icon: 'compass' },
  { to: '/arsiv', label: 'Arşiv', icon: 'library' },
  { to: '/bilgi', label: 'Bilgi', icon: 'bulb' },
];
/** Profil sayfasındaki bölümler. Sağ üstteki profil halkasından açılır. */
export const SECTIONS: { to: string; label: string; icon: IconName; tone: string }[] = [
  { to: '/uyelikler', label: 'Üyelikler', icon: 'card', tone: 'blue' },
  { to: '/takvim', label: 'Takvim', icon: 'calendar', tone: 'red' },
  { to: '/istatistik', label: 'İstatistik', icon: 'chart', tone: 'orange' },
  { to: '/yol', label: 'Yol modu', icon: 'headphones', tone: 'purple' },
];

/** Seçili sekme. Özetler Arşiv'in içindedir. İçerik sayfası (/arsiv/:id), profil ve profilden açılan sayfalar açıldıkları sekmede kalır; önceki sekme bilinmiyorsa Arşiv ve Bugün'dür. */
export function activeTab(pathname: string, previous?: string): string {
  const root = '/' + (pathname.split('/')[1] ?? '');
  if (root === '/profil' || root === '/ayarlar' || SECTIONS.some((s) => s.to === root)) return previous ?? '/';
  if (root === '/ozetler') return '/arsiv';
  return root === '/arsiv' && /^\/arsiv\/[^/]+/.test(pathname) ? previous ?? root : root;
}
