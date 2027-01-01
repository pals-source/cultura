import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, type FormEvent } from 'react';
import { connect, getConfig, getSyncState, setConfig, subscribeSync, syncNow, type SyncConfig, type SyncState } from '../lib/sync';
import { enablePush, pushState } from '../lib/server';
import { getSavedState, savedBroken, syncSaved } from '../lib/posts';
import { Field } from './ui';

export function useSyncState() {
  const [s, setS] = useState<SyncState>(getSyncState());
  useEffect(() => subscribeSync(setS), []);
  return s;
}

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }) : '');

export default function SyncCard() {
  const s = useSyncState();
  const saved = useLiveQuery(getSavedState, []);
  const [trying, setTrying] = useState(false);
  const [cfg, setCfg] = useState<SyncConfig | null | undefined>(undefined);
  const [form, setForm] = useState({ repo: '', token: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => { getConfig().then(setCfg); }, [s.status]);

  /** Süresi dolan anahtarın yerine yenisi; tutmazsa eski bağlantı bozulmaz. */
  async function renew(e: FormEvent) {
    e.preventDefault();
    setErr(''); setBusy(true);
    try {
      await connect({ repo: cfg!.repo, token: form.token });
      setForm({ repo: '', token: '' });
      // Sabah özeti için sunucuda duran anahtar da yenilensin
      if ((await pushState().catch(() => 'off')) === 'on') await enablePush().catch(() => {});
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(''); setBusy(true);
    try {
      await connect(form);
      setForm({ repo: '', token: '' });
      setCfg(await getConfig());
    } catch (x) {
      setErr((x as Error).message);
      await setConfig(null);
    } finally { setBusy(false); }
  }

  if (cfg === undefined) return null;

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Cihazlar arası senkron</h2>
      {cfg ? (
        <>
          <p className="small" style={{ marginTop: 0 }}>
            <b>{cfg.repo}</b> reposuna bağlı. Değişiklikler birkaç saniye içinde ve uygulama her açıldığında eşitlenir.
          </p>
          <p className="small" role="status" style={{ color: s.status === 'error' ? 'var(--danger)' : undefined }}>
            {s.status === 'syncing' && 'Eşitleniyor…'}
            {s.status === 'ok' && `Eşitlendi · ${fmt(s.at)}`}
            {s.status === 'idle' && (s.at ? `Son eşitleme · ${fmt(s.at)}` : 'Bekliyor')}
            {s.status === 'offline' && `Çevrimdışı. İnternet gelince eşitlenecek.${s.at ? ` Son: ${fmt(s.at)}` : ''}`}
            {s.status === 'error' && `Eşitlenemedi: ${s.error}`}
          </p>
          {!s.error && saved && (
            <p className="small" role="status" style={{ color: savedBroken(saved) ? 'var(--danger)' : undefined }}>
              {trying ? 'Kaydet deneniyor…' : saved.fails ? `Kaydet ile eşitlenemedi: ${saved.error}${saved.at ? ` Son: ${fmt(new Date(saved.at).toISOString())}.` : ''} ` : `Kaydet ile eşitlendi · ${fmt(new Date(saved.at!).toISOString())}`}
              {saved.fails > 0 && !trying && <button type="button" className="link" onClick={async () => { setTrying(true); try { await syncSaved(true); } finally { setTrying(false); } }}>Yeniden dene</button>}
            </p>
          )}
          {s.error && (
            <form className="form" style={{ marginBottom: 12 }} onSubmit={renew}>
              <Field label="Yeni erişim anahtarı (github_pat_…)" wide>
                <input type="password" value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })}
                  autoComplete="off" autoCapitalize="off" spellCheck={false} required />
              </Field>
              <div className="field wide row">
                <button className="btn primary" disabled={busy}>{busy ? 'Deneniyor…' : 'Anahtarı değiştir'}</button>
                <a className="btn" href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noreferrer">Anahtarı GitHub'da yenile</a>
              </div>
              {err && <p className="small field wide" role="alert" style={{ color: 'var(--danger)', margin: 0 }}>{err}</p>}
            </form>
          )}
          <div className="row">
            <button className="btn primary" disabled={s.status === 'syncing'} onClick={() => syncNow()}>Şimdi eşitle</button>
            <button className="btn danger" onClick={async () => {
              if (window.confirm('Bu cihazın senkron bağlantısı kaldırılsın mı? Veriler bu cihazda ve GitHub\'da kalır.')) {
                await setConfig(null); setCfg(null);
              }
            }}>Bağlantıyı kaldır</button>
          </div>
        </>
      ) : (
        <form className="form" onSubmit={submit}>
          <p className="small muted field wide" style={{ margin: 0 }}>
            Verilerini GitHub'daki özel (Private) bir repoda tutarak iPhone, iPad ve Mac'te aynı arşivi görürsün.
            Her cihazda bir kez bağlanman yeterli. Bu cihazdaki mevcut veriler repodakilerle birleştirilir, hiçbiri silinmez.
          </p>
          <Field label="Repo (kullanıcı/repo)" wide>
            <input value={form.repo} onChange={(e) => setForm({ ...form, repo: e.target.value })} placeholder="kullanici/cultura-data"
              autoCapitalize="off" autoCorrect="off" spellCheck={false} required />
          </Field>
          <Field label="Erişim anahtarı (github_pat_…)" wide>
            <input type="password" value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })}
              autoComplete="off" autoCapitalize="off" spellCheck={false} required />
          </Field>
          <div className="field wide row">
            <button className="btn primary" disabled={busy}>{busy ? 'Bağlanıyor…' : 'Bağlan ve eşitle'}</button>
          </div>
          {err && <p className="small field wide" style={{ color: 'var(--danger)', margin: 0 }}>{err}</p>}
          <p className="small muted field wide" style={{ margin: 0 }}>
            Anahtar yalnızca bu cihazda saklanır, yedek dosyalarına girmez. “Contents: Read and write” izniyle yalnızca veri reposuna erişen bir anahtar kullan.
          </p>
        </form>
      )}
    </div>
  );
}
