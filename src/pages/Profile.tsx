import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import Icon from '../components/Icon';
import { useSyncState } from '../components/SyncCard';
import { PageHeader, Row, Section, Segmented } from '../components/ui';
import { db } from '../db/db';
import { getSavedState, savedBroken } from '../lib/posts';
import { pushState, serverStatus } from '../lib/server';
import { formatDate } from '../lib/text';
import { applyTheme, type Theme } from '../lib/theme';
import { getTmdbKey } from '../lib/tmdb';
import { SECTIONS } from '../nav';

const SYNC = { off: 'Kapalı', idle: 'Açık', syncing: 'Eşitleniyor', ok: 'Açık', offline: 'Çevrimdışı', error: 'Durdu' };

/** Sağ üstteki halkanın açtığı sayfa: üyelikler gibi bölümler ve bütün ayarlar. */
export default function Profile() {
  const sync = useSyncState();
  const saved = useLiveQuery(getSavedState, []);
  const theme = (useLiveQuery(() => db.settings.get('theme'), [])?.value as Theme | undefined) ?? 'system';
  const lastBackup = useLiveQuery(() => db.settings.get('lastBackup'), [])?.value as string | undefined;
  const n = useLiveQuery(async () => ({ contents: await db.contents.count(), subs: await db.subscriptions.count(), notes: await db.knowledge.count() }), []);
  const [st, setSt] = useState<{ ai?: string; tmdb?: string; push?: string }>({});
  useEffect(() => {
    let on = true;
    const put = (v: typeof st) => { if (on) setSt((o) => ({ ...o, ...v })); };
    serverStatus().then((s) => put({ ai: !s.ok ? undefined : s.ai ? 'Açık' : 'Kapalı' })).catch(() => {});
    getTmdbKey().then((k) => put({ tmdb: k ? 'Bağlı' : 'Bağlı değil' })).catch(() => {});
    pushState().then((p) => put({ push: p === 'on' ? 'Açık' : 'Kapalı' })).catch(() => {});
    return () => { on = false; };
  }, []);

  async function setTheme(t: Theme) {
    await db.settings.put({ key: 'theme', value: t });
    applyTheme(t);
  }

  const broken = sync.status !== 'off' && !sync.error && savedBroken(saved);
  return (
    <>
      <PageHeader title="Profil" back={{ to: '/', label: 'Geri' }} />
      <div className="group profile-head">
        <span className="ring"><Icon name="person" size={34} /></span>
        <span className="row-main"><b>Arşivin</b>{n && <span className="row-sub">{n.contents} içerik · {n.subs} üyelik · {n.notes} bilgi notu</span>}</span>
      </div>

      <Section title="Bölümler">
        <div className="group">{SECTIONS.map((s) => <Row key={s.to} icon={s.icon} tone={s.tone} title={s.label} to={s.to} />)}</div>
      </Section>

      <Section title="Ayarlar">
        <p className="eyebrow">Görünüm</p>
        <Segmented label="Görünüm" value={theme} onChange={setTheme} options={{ system: 'Sistem', light: 'Açık', dark: 'Koyu' }} />
        <div className="group">
          <Row icon="refresh" tone="green" title="Cihazlar arası senkron" sub={broken ? 'Kaydet bağlantısı çalışmıyor' : undefined} end={sync.error ? 'Durdu' : SYNC[sync.status]} to="/ayarlar/senkron" />
          <Row icon="spark" tone="purple" title="Yapay zekâ" end={st.ai} to="/ayarlar/yapay-zeka" />
          <Row icon="play" tone="blue" title="Film ve dizi bilgisi" end={st.tmdb} to="/ayarlar/film-dizi" />
          <Row icon="bell" tone="red" title="Bildirimler" end={st.push} to="/ayarlar/bildirim" />
          <Row icon="tray" tone="gray" title="Yedek ve veri" sub={`Son yedek: ${lastBackup ? formatDate(lastBackup) : 'alınmadı'}`} to="/ayarlar/yedek" />
        </div>
        <p className="group-note">Cultura {__APP_VERSION__}</p>
      </Section>
    </>
  );
}
