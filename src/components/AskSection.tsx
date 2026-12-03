import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';

import { spoilerBoundary } from '../db/content';
import { db, newId, now } from '../db/db';
import { CONTENT_TYPES, type Content } from '../db/types';
import { ASK_KINDS, boundaryOf, boundarySentence, buildPrompt, chatgptUrl, claudeUrl, type AskKind } from '../lib/ask';
import { askAI, serverStatus } from '../lib/server';
import { getConfig } from '../lib/sync';
import { formatDate } from '../lib/text';
import { confirmDelete, Sheet } from './ui';

interface Draft { question: string; boundary?: string; prompt: string; at: string }
const draftKey = (id: string) => `cultura.ask.${id}`;
const loadDraft = (id: string): Draft | null => { try { return JSON.parse(localStorage.getItem(draftKey(id)) ?? 'null'); } catch { return null; } };
const saveDraft = (id: string, d: Draft | null) => { try { if (d) localStorage.setItem(draftKey(id), JSON.stringify(d)); else localStorage.removeItem(draftKey(id)); } catch { /* ignore */ } };

export default function AskSection({ c }: { c: Content }) {
  const answers = useLiveQuery(() => db.answers.where('contentId').equals(c.id).reverse().sortBy('createdAt'), [c.id]) ?? [];
  const [asking, setAsking] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(() => loadDraft(c.id));
  const [open, setOpen] = useState<string | null>(null);
  const [flash, setFlash] = useState('');

  useEffect(() => { setDraft(loadDraft(c.id)); }, [c.id, asking]);

  async function toCard(a: { id: string; question: string; answer: string }) {
    const t = now();
    const id = newId();
    const q = `${c.title}: ${a.question}`;
    await db.knowledge.add({
      id, title: q.length > 80 ? q.slice(0, 77) + '…' : q, category: 'Diğer',
      question: q, answer: a.answer, sources: [], tags: [CONTENT_TYPES[c.type].toLocaleLowerCase('tr'), c.title],
      relatedContentIds: [c.id], createdAt: t, updatedAt: t,
    });
    setFlash('Bilgi kartı olarak eklendi. Bilgi → Kartlar bölümünde tekrar edebilirsin.');
    setTimeout(() => setFlash(''), 4000);
  }

  return (
    <div className="card">
      <div className="spread">
        <h2 style={{ margin: 0 }}>Sorular ve cevaplar</h2>
        <button className="btn primary" onClick={() => setAsking(true)}>Soru sor</button>
      </div>
      {draft && !asking && (
        <div className="lookup" style={{ marginTop: 10 }}>
          <div className="small"><b>Bekleyen soru:</b> {draft.question}</div>
          <SaveAnswer contentId={c.id} draft={draft} onDone={() => { saveDraft(c.id, null); setDraft(null); }} />
        </div>
      )}
      {flash && <p className="small" role="status" style={{ color: 'var(--primary)' }}>{flash}</p>}
      {answers.length === 0 && !draft && (
        <p className="small muted" style={{ marginBottom: 0 }}>
          Spoiler sınırını koruyan hazır bir soru oluştur, ChatGPT ya da Claude'a yapıştır, cevabı buraya kaydet.
        </p>
      )}
      {answers.map((a) => (
        <div key={a.id} style={{ borderTop: '1px solid var(--border)', marginTop: 10, paddingTop: 10 }}>
          <button onClick={() => setOpen(open === a.id ? null : a.id)} aria-expanded={open === a.id}
            style={{ all: 'unset', cursor: 'pointer', display: 'block', width: '100%' }}>
            <b>{a.question}</b>
            <span className="row small muted" style={{ marginTop: 2 }}>
              <span className="badge">{a.spoilerBoundary ? `Sınır: ${a.spoilerBoundary}` : 'Sınırsız'}</span>
              {a.source && <span>{a.source}</span>}<span>· {formatDate(a.createdAt)}</span>
            </span>
          </button>
          {open === a.id && (
            <>
              <p style={{ whiteSpace: 'pre-wrap', margin: '8px 0' }}>{a.answer}</p>
              <div className="row">
                <button className="btn" onClick={() => toCard(a)}>Bilgi kartı yap</button>
                <button className="btn danger" onClick={() => confirmDelete('Bu cevap') && db.answers.delete(a.id)}>Sil</button>
              </div>
            </>
          )}
        </div>
      ))}
      {asking && <AskSheet c={c} onClose={() => setAsking(false)} onAnswered={(id) => { setOpen(id ?? null); setFlash('Cevap kaydedildi.'); setTimeout(() => setFlash(''), 3000); }} />}
    </div>
  );
}

function AskSheet({ c, onClose, onAnswered }: { c: Content; onClose: () => void; onAnswered: (id?: string) => void }) {
  const episodes = useLiveQuery(() => db.episodes.where('contentId').equals(c.id).toArray(), [c.id]);
  const events = useLiveQuery(() => db.watchEvents.where('contentId').equals(c.id).toArray(), [c.id]);
  const editions = useLiveQuery(() => db.editions.where('contentId').equals(c.id).toArray(), [c.id]);
  const kinds = (Object.keys(ASK_KINDS) as AskKind[]).filter((k) => !ASK_KINDS[k].types || ASK_KINDS[k].types!.includes(c.type));
  const [kind, setKind] = useState<AskKind>(kinds[0]);
  const [question, setQuestion] = useState(() => ASK_KINDS[kinds[0]].text(c));
  const [withNotes, setWithNotes] = useState(false);
  const [copied, setCopied] = useState('');
  const [aiReady, setAiReady] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [aiErr, setAiErr] = useState('');

  useEffect(() => {
    let live = true;
    Promise.all([getConfig(), serverStatus()]).then(([cfg, st]) => { if (live) setAiReady(!!cfg && st.ai); }).catch(() => {});
    return () => { live = false; };
  }, []);

  const boundary = useMemo(() => {
    if (!episodes || !events || !editions) return null;
    const watched = new Set(events.map((e) => e.episodeId));
    return { value: boundaryOf(c, { boundary: spoilerBoundary(episodes, watched), editions }) };
  }, [c, episodes, events, editions]);

  if (!boundary) return null;
  const prompt = buildPrompt(c, question, boundary.value, withNotes ? c.notes : undefined);

  async function answerHere() {
    if (!question.trim() || thinking) return;
    setThinking(true); setAiErr('');
    try {
      const r = await askAI(prompt);
      const t = now();
      const id = newId();
      await db.answers.add({ id, contentId: c.id, question: question.trim(), answer: r.answer.trim(), spoilerBoundary: boundary!.value, source: /gemini/i.test(r.model) ? 'Gemini' : r.model, createdAt: t, updatedAt: t });
      onAnswered(id);
      onClose();
    } catch (e) { setAiErr((e as Error).message); } finally { setThinking(false); }
  }

  async function go(target: 'copy' | 'chatgpt' | 'claude') {
    if (!question.trim()) return;
    saveDraft(c.id, { question: question.trim(), boundary: boundary!.value, prompt, at: now() });
    let ok = false;
    try { await navigator.clipboard.writeText(prompt); ok = true; } catch { /* ignore */ }
    if (target === 'copy') { setCopied(ok ? 'Kopyalandı. İstediğin yapay zekâya yapıştır, cevabı buraya kaydet.' : 'Kopyalanamadı; aşağıdaki metni elle seç.'); return; }
    window.open(target === 'chatgpt' ? chatgptUrl(prompt) : claudeUrl(prompt), '_blank', 'noopener');
    onClose();
  }

  return (
    <Sheet title="Soru sor" onClose={onClose}>
      <div className="stack">
        <div className="chips">
          {kinds.map((k) => (
            <button key={k} type="button" className={'chip' + (kind === k ? ' on' : '')}
              onClick={() => { setKind(k); setQuestion(ASK_KINDS[k].text(c)); }}>{ASK_KINDS[k].label}</button>
          ))}
        </div>
        <textarea value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Sorunu yaz…" autoFocus={kind === 'free'} aria-label="Soru" />
        <div className="card small" style={{ background: 'var(--surface-2)' }}>
          <b>Spoiler sınırı:</b> {boundarySentence(c, boundary.value)}
        </div>
        {c.notes && (
          <label className="row small" style={{ flexWrap: 'nowrap' }}>
            <input type="checkbox" checked={withNotes} onChange={(e) => setWithNotes(e.target.checked)} />
            Kendi notlarımı da ekle (notların yapay zekâ servisine gider)
          </label>
        )}
        {aiReady && (
          <button className="btn primary" onClick={answerHere} disabled={!question.trim() || thinking}>
            {thinking ? 'Cevap hazırlanıyor…' : "Cultura'da cevapla"}
          </button>
        )}
        {aiErr && <p className="small" role="alert" style={{ color: 'var(--danger)', margin: 0 }}>{aiErr}</p>}
        <div className="row">
          <button className={'btn' + (aiReady ? '' : ' primary')} onClick={() => go('chatgpt')} disabled={!question.trim()}>ChatGPT'de aç</button>
          <button className={'btn' + (aiReady ? '' : ' primary')} onClick={() => go('claude')} disabled={!question.trim()}>Claude'da aç</button>
          <button className="btn" onClick={() => go('copy')} disabled={!question.trim()}>Kopyala</button>
        </div>
        {copied && <p className="small" role="status" style={{ margin: 0 }}>{copied}</p>}
        <details>
          <summary className="small muted">Gönderilecek metni gör</summary>
          <pre className="prompt">{prompt}</pre>
        </details>
        <p className="small muted" style={{ margin: 0 }}>
          Cevabı aldıktan sonra bu içeriğin sayfasına dön; “Bekleyen soru” kutusuna yapıştırıp kaydedebilirsin.
        </p>
      </div>
    </Sheet>
  );
}

function SaveAnswer({ contentId, draft, onDone }: { contentId: string; draft: Draft; onDone: () => void }) {
  const [answer, setAnswer] = useState('');
  const [source, setSource] = useState('ChatGPT');
  return (
    <form className="stack" style={{ marginTop: 8 }} onSubmit={async (e) => {
      e.preventDefault();
      if (!answer.trim()) return;
      const t = now();
      await db.answers.add({ id: newId(), contentId, question: draft.question, answer: answer.trim(), spoilerBoundary: draft.boundary, source, createdAt: t, updatedAt: t });
      onDone();
    }}>
      <textarea value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Gelen cevabı buraya yapıştır" aria-label="Cevap" />
      <div className="row">
        <select style={{ width: 'auto' }} value={source} onChange={(e) => setSource(e.target.value)} aria-label="Kaynak">
          {['ChatGPT', 'Claude', 'Gemini', 'Diğer'].map((s) => <option key={s}>{s}</option>)}
        </select>
        <button className="btn primary" disabled={!answer.trim()}>Cevabı kaydet</button>
        <button type="button" className="btn ghost" onClick={() => confirmDelete('Bekleyen soru') && onDone()}>Vazgeç</button>
      </div>
    </form>
  );
}
