import { useEffect, useState } from 'react';
import { getConfig } from '../lib/sync';
import { disablePush, enablePush, getApiUrl, pushState, serverStatus, setApiUrl, testPush } from '../lib/server';
import { Field } from './ui';

type Push = Awaited<ReturnType<typeof pushState>>;

export default function ServerCard() {
  const [url, setUrl] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; ai: boolean; model?: string } | null>(null);
  const [push, setPush] = useState<Push | null>(null);
  const [synced, setSynced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function refresh() {
    const u = await getApiUrl();
    setUrl(u); setInput(u);
    setSynced(!!(await getConfig()));
    setStatus(u ? await serverStatus() : null);
    setPush(await pushState().catch(() => 'unsupported' as const));
  }
  useEffect(() => { refresh(); }, []);
  if (url === null) return null;

  async function run(f: () => Promise<unknown>, ok: string) {
    setBusy(true); setMsg(null);
    try { await f(); setMsg({ ok: true, text: ok }); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); refresh(); }
  }

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>AI ve bildirimler</h2>
      <p className="small muted" style={{ marginTop: 0 }}>
        Kendi ücretsiz Vercel sunucun üzerinden sorulara uygulama içinde AI cevap verir ve her sabah tek bir özet bildirimi gelir
        (bugün çıkan bölümler, yenilenecek üyelikler, tekrar kartları). Sunucu, senkron anahtarınla yetki kontrolü yapar.
      </p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); run(() => setApiUrl(input || null), input ? 'Sunucu adresi kaydedildi.' : 'Sunucu adresi kaldırıldı.'); }}>
        <Field label="Sunucu adresi" wide>
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="https://cultura-xxx.vercel.app"
            inputMode="url" autoCapitalize="off" autoComplete="off" spellCheck={false} />
        </Field>
        <div className="field wide row"><button className="btn" disabled={busy || input === url}>Kaydet</button></div>
      </form>
      {url && (
        <p className="small">
          Durum: {status === null ? 'kontrol ediliyor…' : !status.ok ? <b style={{ color: 'var(--danger)' }}>sunucuya ulaşılamadı</b>
            : status.ai ? <b style={{ color: 'var(--primary)' }}>bağlı · AI hazır ({status.model})</b> : <b>bağlı · Gemini anahtarı eksik</b>}
        </p>
      )}
      {url && !synced && <p className="small" style={{ color: 'var(--danger)' }}>Önce yukarıdan cihazlar arası senkronu bağla.</p>}
      {url && synced && status?.ok && (
        <div className="row">
          {push === 'on' && <>
            <span className="small">Günlük bildirim açık (her sabah ~09:00).</span>
            <button className="btn" disabled={busy} onClick={() => run(testPush, 'Deneme bildirimi gönderildi.')}>Deneme bildirimi</button>
            <button className="btn danger" disabled={busy} onClick={() => run(disablePush, 'Bu cihazda bildirimler kapatıldı.')}>Kapat</button>
          </>}
          {push === 'off' && <button className="btn primary" disabled={busy} onClick={() => run(enablePush, 'Bu cihazda bildirimler açıldı.')}>Bu cihazda bildirimleri aç</button>}
          {push === 'denied' && <span className="small">Bildirim izni reddedilmiş. Cihaz ayarlarından Cultura'ya izin ver.</span>}
          {push === 'unsupported' && <span className="small">Bu tarayıcı bildirim desteklemiyor. iPhone ve iPad'de Cultura'yı ana ekrandan açman gerekir.</span>}
        </div>
      )}
      {msg && <p className="small" role="status" style={{ color: msg.ok ? 'var(--primary)' : 'var(--danger)' }}>{msg.text}</p>}
      <p className="small muted" style={{ marginBottom: 0 }}>
        Sorular Vercel'in ücretsiz aylık AI kredisiyle Google Gemini'ye gider. Notların yalnızca “Kendi notlarımı da ekle” işaretlersen gider.
        Bildirimleri açtığında sabah özetini hazırlayabilmek için senkron anahtarın sunucuda şifreli saklanır.
      </p>
    </div>
  );
}
