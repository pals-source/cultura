import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { saveAiKey, serverStatus } from '../lib/server';
import { getConfig } from '../lib/sync';

/** Yapay zekâyı tek anahtarla açar. Anahtar sunucuda şifreli durur, bütün cihazlarda geçerlidir. */
export default function AiCard() {
  const [st, setSt] = useState<{ ok: boolean; ai: boolean } | null>(null);
  const [synced, setSynced] = useState(false);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const refresh = async () => { setSynced(!!(await getConfig())); setSt(await serverStatus()); };
  useEffect(() => { refresh(); }, []);

  async function save(k: string | null) {
    setBusy(true); setErr('');
    try { await saveAiKey(k); setKey(''); await refresh(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="card stack">
      <h2 style={{ marginBottom: 0 }}>Yapay zekâ</h2>
      {st === null ? <p className="muted">Kontrol ediliyor…</p> : st.ai ? (
        <div className="spread"><span>Açık. Özetler ve açıklamalar uygulamanın içinde gelir.</span>
          <button className="btn danger" disabled={busy} onClick={() => window.confirm('Yapay zekâ bütün cihazlarında kapatılsın mı?') && save(null)}>Kapat</button></div>
      ) : !st.ok ? <p className="muted">Sunucuya ulaşılamadı. İnternet bağlantını kontrol et.</p>
        : !synced ? <p className="muted">Önce <Link to="/ayarlar/senkron">cihazlar arası senkronu</Link> bağla.</p> : (
          <>
            <p className="muted">Özet, açıklama ve ekran görüntüsünden öneri bulma için Google'ın ücretsiz Gemini anahtarı gerekiyor. Kart istemez, bir cihazda girmen yeter.</p>
            <a className="btn" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">1. Google'dan ücretsiz anahtar al</a>
            <form className="row" style={{ flexWrap: 'nowrap' }} onSubmit={(e) => { e.preventDefault(); save(key); }}>
              <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="2. Anahtarı buraya yapıştır" aria-label="Gemini anahtarı" autoComplete="off" autoCapitalize="off" spellCheck={false} />
              <button className="btn primary" disabled={busy || !key.trim()}>{busy ? '…' : 'Aç'}</button>
            </form>
          </>
        )}
      {err && <p className="error" role="alert">{err}</p>}
      <p className="source">Ücretsiz katmanda Google gönderilen soruları ürünlerini geliştirmek için kullanabilir. Notların yalnızca sen işaretlersen gider.</p>
    </div>
  );
}
