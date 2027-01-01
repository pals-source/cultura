import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { db, requestPersistence } from '../db/db';
import { counts, downloadBackup, parseBackup, restoreBackup } from '../lib/backup';
import { formatDate } from '../lib/text';
import { applyTheme, type Theme } from '../lib/theme';
import AiCard from '../components/AiCard';
import { PageHeader } from '../components/ui';
import SyncCard from '../components/SyncCard';
import { getConfig, syncNow } from '../lib/sync';
import TmdbCard from '../components/TmdbCard';
import ServerCard from '../components/ServerCard';

const LABELS: Record<string, string> = {
  contents: 'içerik', editions: 'kitap kopyası', quotes: 'alıntı', episodes: 'bölüm',
  watchEvents: 'izleme kaydı', subscriptions: 'üyelik', knowledge: 'bilgi notu',
};

const back = { to: '/profil', label: 'Geri' };

/** Profil sayfasındaki ayar satırlarının açtığı sayfalar. */
export default function Settings() {
  const { bolum } = useParams();
  switch (bolum) {
    case 'yapay-zeka': return <section className="stack solo"><PageHeader title="Yapay zekâ" back={back} /><AiCard /></section>;
    case 'senkron': return <section className="stack solo"><PageHeader title="Cihazlar arası senkron" back={back} /><SyncCard /></section>;
    case 'film-dizi': return <section className="stack solo"><PageHeader title="Film ve dizi bilgisi" back={back} /><TmdbCard /></section>;
    case 'bildirim': return <section className="stack"><PageHeader title="Bildirimler" back={back} /><ServerCard /><BadgeCard /></section>;
    case 'yedek': return <Backup />;
    default: return <Navigate to="/profil" replace />;
  }
}

function Backup() {
  const lastBackup = useLiveQuery(() => db.settings.get('lastBackup'), [])?.value as string | undefined;
  const stats = useLiveQuery(async () => ({
    contents: await db.contents.count(), subscriptions: await db.subscriptions.count(), knowledge: await db.knowledge.count(),
  }), []);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { navigator.storage?.persisted?.().then(setPersisted).catch(() => {}); }, []);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setMsg(null);
    try {
      const b = parseBackup(await file.text());
      const n = counts(b);
      const summary = Object.entries(n).filter(([k, v]) => v && LABELS[k]).map(([k, v]) => `${v} ${LABELS[k]}`).join(', ') || 'boş yedek';
      const synced = !!(await getConfig());
      if (!window.confirm(`Yedek (${formatDate(b.exportedAt)}): ${summary}.\n\n${synced ? 'Senkron açık: bütün cihazlarındaki' : 'Bu cihazdaki'} TÜM veri bu yedekle değiştirilecek, yedekten sonra eklediklerin silinecek.${b.data.posts ? '' : ' Bu yedek Öneriler bölümünden eski olduğu için oradaki gönderilerin olduğu gibi kalacak.'} Devam edilsin mi?`)) return;
      // Önce diğer cihazlardan gelenleri al ki yedekte olmayanlar onlarda da silinsin
      if (synced) await syncNow();
      await restoreBackup(b);
      if (synced) syncNow();
      const t = (b.data.settings as { key: string; value: unknown }[]).find((s) => s.key === 'theme');
      applyTheme((t?.value as Theme) ?? 'system');
      setMsg({ ok: true, text: `Geri yüklendi: ${summary}.` });
    } catch (e) {
      setMsg({ ok: false, text: `${(e as Error).message} Mevcut verine dokunulmadı.` });
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <section className="stack">
      <PageHeader title="Yedek ve veri" back={back} />

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Yedekleme</h2>
        <p className="small muted" style={{ marginTop: 0 }}>
          Verilerin bu cihazda, tarayıcının içinde saklanır (senkron açıksa GitHub'daki özel repona da). Yedek dosyasını iCloud Drive'a kaydedersen
          başka cihaza taşıyabilir ya da kaybolursa geri yükleyebilirsin.
        </p>
        <p className="small">Son yedek: <b>{lastBackup ? formatDate(lastBackup) : 'hiç alınmadı'}</b></p>
        <div className="row">
          <button className="btn primary" onClick={() => downloadBackup().catch((e) => setMsg({ ok: false, text: String(e) }))}>Yedek al (JSON)</button>
          <button className="btn" onClick={() => fileRef.current?.click()}>Yedekten geri yükle</button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => onFile(e.target.files?.[0])} />
        </div>
        {msg && <p className="small" role="status" style={{ color: msg.ok ? 'var(--primary)' : 'var(--danger)' }}>{msg.text}</p>}
      </div>

      <div className="card small">
        <h2 style={{ marginTop: 0 }}>Veri</h2>
        {stats && <p style={{ marginTop: 0 }}>{stats.contents} içerik · {stats.subscriptions} üyelik · {stats.knowledge} bilgi notu</p>}
        <p className="muted">
          Kalıcı depolama: {persisted === null ? 'bilinmiyor' : persisted ? 'açık' : 'kapalı'}
          {persisted === false && <> · <button className="btn ghost small" onClick={async () => setPersisted(await requestPersistence())}>İste</button></>}
        </p>
        <p className="muted" style={{ marginBottom: 0 }}>
          iPhone/iPad: Safari'de paylaş menüsünden “Ana Ekrana Ekle”. Mac: Safari'de Dosya → “Dock'a Ekle”.
          Ana ekrandaki uygulama ile Safari sekmesinin verileri ayrıdır.
        </p>
      </div>
      <p className="small muted">Cultura {__APP_VERSION__}</p>
    </section>
  );
}

function BadgeCard() {
  const supported = typeof Notification !== 'undefined' && 'setAppBadge' in navigator;
  const [perm, setPerm] = useState(() => (typeof Notification !== 'undefined' ? Notification.permission : 'denied'));
  if (!supported) return null;
  return (
    <div className="card small">
      <h2 style={{ marginTop: 0 }}>Ana ekran rozeti</h2>
      <p style={{ marginTop: 0 }} className="muted">Uygulama ikonunda yeni çıkan bölüm ve bekleyen bilgi kartı sayısını gösterir. iPhone'da bunun için bildirim izni gerekir; uygulama bildirim göndermez.</p>
      {perm === 'granted' ? <b>Açık ✓</b> : perm === 'denied' ? <span>İzin kapalı. Ayarlar → Bildirimler → Cultura'dan açabilirsin.</span> : (
        <button className="btn primary" onClick={async () => setPerm(await Notification.requestPermission())}>Rozeti aç</button>
      )}
    </div>
  );
}
