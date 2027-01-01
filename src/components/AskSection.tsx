import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { sortEpisodes, spoilerBoundary } from '../db/content';
import { db, newId, now } from '../db/db';
import { CONTENT_TYPES, type Answer, type Content } from '../db/types';
import { ASK_KINDS, boundaryOf, boundaryNote, buildPrompt, chatgptUrl, claudeUrl, explainQuestion, kindsFor, summaryLabel, type AskKind } from '../lib/ask';
import { startJob, useJobs, watchJobs } from '../lib/jobs';
import { aiReady, aiWasReady } from '../lib/server';
import { getCast } from '../lib/extras';
import { quickSources, withSources } from '../lib/sources';
import { castIn, type CastMember } from '../lib/tmdb';
import { formatDate } from '../lib/text';
import type { IconName } from './Icon';
import Icon from './Icon';
import { confirmDelete, Row, Section, Sheet } from './ui';

interface Draft { question: string; boundary?: string; prompt: string; at: string }
const draftKey = (id: string) => `cultura.ask.${id}`;
const loadDraft = (id: string): Draft | null => { try { return JSON.parse(localStorage.getItem(draftKey(id)) ?? 'null'); } catch { return null; } };
const saveDraft = (id: string, d: Draft | null) => { try { if (d) localStorage.setItem(draftKey(id), JSON.stringify(d)); else localStorage.removeItem(draftKey(id)); } catch { /* ignore */ } };

const LOOK: Record<AskKind, { icon: IconName; tone: string; sub?: string }> = {
  explain: { icon: 'question', tone: 'orange', sub: 'Bir sahneyi, cümleyi ya da kavramı sor' },
  summary: { icon: 'text', tone: 'blue' },
  characters: { icon: 'people', tone: 'purple' },
  ideas: { icon: 'bulb', tone: 'green' },
  ending: { icon: 'flag', tone: 'red' },
  recommend: { icon: 'spark', tone: 'purple' },
  free: { icon: 'more', tone: 'gray' },
};

async function toCard(c: Content, a: { question: string; answer: string }) {
  const t = now();
  const q = `${c.title}: ${a.question}`;
  await db.knowledge.add({
    id: newId(), title: q.length > 80 ? q.slice(0, 77) + '…' : q, category: 'Diğer', question: q, answer: a.answer, sources: [],
    tags: [CONTENT_TYPES[c.type].toLocaleLowerCase('tr'), c.title], relatedContentIds: [c.id], createdAt: t, updatedAt: t,
  });
}

export default function AskSection({ c }: { c: Content }) {
  const answers = useLiveQuery(() => db.answers.where('contentId').equals(c.id).reverse().sortBy('createdAt'), [c.id]) ?? [];
  const [kind, setKind] = useState<AskKind | null>(null);
  const [draft, setDraft] = useState<Draft | null>(() => loadDraft(c.id));
  const [read, setRead] = useState<Answer | null>(null);
  const jobs = useJobs();
  const jobOf = (k: AskKind) => jobs.filter((j) => j.contentId === c.id && j.kind === k && j.status !== 'done').pop();

  // "Cevap hazır" bildiriminden gelindiyse cevabı aç
  const { state } = useLocation();
  const nav = useNavigate();
  const wanted = (state as { answer?: string } | null)?.answer;
  useEffect(() => {
    if (!wanted) return;
    nav('.', { replace: true, state: null });
    db.answers.get(wanted).then((a) => { if (a && a.contentId === c.id) { setKind(null); setRead(a); } });
  }, [wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Section title="Özetle ve açıkla" sub={c.status === 'completed' ? undefined : 'Cevaplar kaldığın yerden sonrasını açık etmeyecek biçimde istenir'}>
      <div className="group">
        {kindsFor(c).map((k) => <Row key={k} icon={LOOK[k].icon} tone={LOOK[k].tone} title={k === 'summary' ? summaryLabel(c) : ASK_KINDS[k].label} sub={jobOf(k) ? (jobOf(k)!.status === 'running' ? 'Cevap hazırlanıyor…' : 'Cevap alınamadı, yeniden denemek için dokun') : LOOK[k].sub}
          end={jobOf(k)?.status === 'running' ? <span className="spin" /> : undefined} onClick={() => setKind(k)} />)}
      </div>
      {draft && !kind && (
        <div className="card" style={{ marginTop: 16 }}>
          <h3>Cevabı aldın mı?</h3>
          <p className="muted small" style={{ margin: '2px 0 10px', whiteSpace: 'pre-wrap' }}>{draft.question}</p>
          <SaveAnswer contentId={c.id} draft={draft} onDone={() => { saveDraft(c.id, null); setDraft(null); }} />
        </div>
      )}
      {answers.length > 0 && (
        <div className="group" style={{ marginTop: 16 }}>
          {answers.map((a) => <Row key={a.id} title={<span className="clamp2">{a.question}</span>} sub={[a.source, formatDate(a.createdAt)].filter(Boolean).join(' · ')} onClick={() => setRead(a)} />)}
        </div>
      )}
      {read && (
        <Sheet title="Kayıtlı cevap" onClose={() => setRead(null)}>
          <AnswerView c={c} a={read} />
          <p className="source" style={{ margin: '12px 0' }}>{read.spoilerBoundary ? `${read.spoilerBoundary} sınırına göre soruldu.` : 'Spoiler sınırı olmadan soruldu.'}</p>
          <button className="btn danger" onClick={async () => { if (confirmDelete('Bu cevap')) { await db.answers.delete(read.id); setRead(null); } }}>Cevabı sil</button>
        </Sheet>
      )}
      {kind && <AskSheet c={c} kind={kind} answers={answers} onClose={() => { setKind(null); setDraft(loadDraft(c.id)); }} />}
    </Section>
  );
}

/** "Kim kimdi?" cevabında adı geçenlerin oyuncu fotoğrafları. Fotoğraf yoksa yalnızca yazı kalır. */
function Faces({ c, text }: { c: Content; text: string }) {
  const [cast, setCast] = useState<CastMember[]>([]);
  useEffect(() => { let live = true; getCast(c).then((x) => { if (live) setCast(x); }); return () => { live = false; }; }, [c.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const people = castIn(text, cast);
  if (!people.length) return null;
  return (
    <ul className="faces" aria-label="Oyuncular">
      {people.map((p) => <li key={p.name}><img src={p.photo} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /><b>{p.character}</b><small>{p.name}</small></li>)}
    </ul>
  );
}

function AnswerView({ c, a, writing }: { c: Content; a: { question: string; answer: string }; writing?: boolean }) {
  const [saved, setSaved] = useState(false);
  return (
    <div className="answer">
      <p className="answer-q">{a.question}</p>
      {a.question === ASK_KINDS.characters.label && <Faces c={c} text={a.answer} />}
      <p className="prose">{a.answer}</p>
      {!writing && <button className="link" disabled={saved} onClick={async () => { await toCard(c, a); setSaved(true); }}>{saved ? 'Bilgi kartlarına eklendi' : 'Bilgi kartı yap'}</button>}
    </div>
  );
}

function AskSheet({ c, kind, answers, onClose }: { c: Content; kind: AskKind; answers: Answer[]; onClose: () => void }) {
  const episodes = useLiveQuery(() => db.episodes.where('contentId').equals(c.id).toArray(), [c.id]);
  const events = useLiveQuery(() => db.watchEvents.where('contentId').equals(c.id).toArray(), [c.id]);
  const editions = useLiveQuery(() => db.editions.where('contentId').equals(c.id).toArray(), [c.id]);
  const writing = kind === 'explain' || kind === 'free';
  const [text, setText] = useState('');
  const [ep, setEp] = useState('');
  const [page, setPage] = useState('');
  const [withNotes, setWithNotes] = useState(false);
  const [ai, setAi] = useState<boolean | null>(() => aiWasReady() || null);
  const [copied, setCopied] = useState('');
  const jobs = useJobs();
  /** Ekrandaki cevaplar: kayıtlı bir cevap ya da hazırlanan iş. Sürmekte olan iş varsa ekran ondan açılır. */
  const [items, setItems] = useState<(Answer | string)[]>(() => jobs.filter((j) => j.contentId === c.id && j.kind === kind && j.status === 'running').map((j) => j.id));
  const rows = items.flatMap((i): { question: string; answer: string; status: 'running' | 'done' | 'error'; error?: string; old?: boolean }[] => {
    if (typeof i !== 'string') return [{ question: i.question, answer: i.answer, status: 'done', old: true }];
    const j = jobs.find((x) => x.id === i);
    return j ? [{ question: j.question, answer: j.text, status: j.status, error: j.error }] : [];
  });
  const talk = rows.filter((r) => r.status === 'done');
  const live = rows.find((r) => r.status === 'running');
  const thinking = !!live;
  const err = rows[rows.length - 1]?.error;
  useEffect(() => watchJobs(c.id, kind), [c.id, kind]);

  const ctx = useMemo(() => {
    if (!episodes || !events || !editions) return null;
    const ids = new Set(events.map((e) => e.episodeId));
    const boundary = boundaryOf(c, { boundary: spoilerBoundary(episodes, ids), editions });
    return { boundary, last: c.status === 'completed' ? sortEpisodes(episodes).pop() : spoilerBoundary(episodes, ids), seen: sortEpisodes(episodes.filter((e) => ids.has(e.id))).reverse() };
  }, [c, episodes, events, editions]);

  useEffect(() => { let live = true; aiReady().then((r) => { if (live) setAi(r); }).catch(() => { if (live) setAi(false); }); return () => { live = false; }; }, []);

  const where = ep || (page.trim() ? `${page.trim()}. sayfa` : '');
  /** Ekranda ve kayıtta görünen kısa soru */
  const label = kind === 'explain' ? [where, text.trim()].filter(Boolean).join(': ') : kind === 'free' ? text.trim() : kind === 'summary' ? summaryLabel(c) : ASK_KINDS[kind].label;
  const question = kind === 'explain' ? (text.trim() ? explainQuestion(text, where) : '') : kind === 'free' ? text.trim() : ASK_KINDS[kind].text(c);

  function promptFor(q: string) {
    const before = talk.slice(-2).map((t) => `Soru: ${t.question}\nCevap: ${t.answer}`).join('\n\n');
    return buildPrompt(c, q, ctx!.boundary, withNotes ? c.notes : undefined) + (before ? `\n\nBu konuda daha önce konuştuklarımız:\n${before.slice(-6000)}` : '');
  }

  function ask(q: string, shown = q) {
    if (!q || thinking || !ctx) return;
    const prompt = promptFor(q);
    const id = startJob({ contentId: c.id, title: c.originalTitle || c.title, kind, question: shown, boundary: ctx.boundary }, async () => {
      const sources = kind === 'recommend' || c.status === 'planned' ? { text: '', names: [] } : await quickSources(c, ctx.last);
      return { prompt: withSources(prompt, sources), sources };
    });
    setItems((x) => [...x.filter((i) => typeof i !== 'string' || jobs.find((j) => j.id === i)?.status !== 'error'), id]);
    setText('');
  }

  // Hazır sorularda yazacak bir şey yok; dokununca cevap gelmeye başlar
  const auto = !writing && ai === true && !!ctx;
  useEffect(() => {
    if (!auto || items.length) return;
    // Aynı yere kadar daha önce hazırlanmış cevap varsa bekletmeden onu göster
    const old = answers.find((a) => a.question === label && a.spoilerBoundary === ctx.boundary);
    if (old) setItems([old]); else ask(question, label);
  }, [auto]); // eslint-disable-line react-hooks/exhaustive-deps

  async function go(target: 'copy' | 'chatgpt' | 'claude') {
    if (!question || !ctx) return;
    const prompt = promptFor(question);
    saveDraft(c.id, { question: label, boundary: ctx.boundary, prompt, at: now() });
    if (target !== 'copy') { window.open(target === 'chatgpt' ? chatgptUrl(prompt) : claudeUrl(prompt), '_blank', 'noopener'); onClose(); return; }
    try { await navigator.clipboard.writeText(prompt); setCopied('Kopyalandı. Cevabı bu sayfaya dönüp kaydedebilirsin.'); } catch { setCopied('Kopyalanamadı.'); }
  }

  const title = kind === 'summary' ? summaryLabel(c) : kind === 'explain' ? 'Neyi anlamadın?' : ASK_KINDS[kind].label;
  return (
    <Sheet title={title} onClose={onClose} className={writing || rows.length ? 'tall' : ''}>
      {!ctx || ai === null ? <div className="thinking"><span className="spin" />Hazırlanıyor…</div> : (
        <div className="stack">
          {rows.map((t, i) => t.answer && t.status !== 'error' && <AnswerView key={i} c={c} a={t} writing={t.status === 'running'} />)}
          {rows.some((t) => t.old) && !thinking && talk.length === 1 && <button className="link" style={{ justifySelf: 'start' }} onClick={() => { setItems([]); ask(question, label); }}>Daha önce hazırlanmıştı. Yeniden hazırla</button>}
          {live && <div className="thinking" role="status"><span className="spin" /><span>{live.answer ? 'Yazılıyor…' : 'Cevap hazırlanıyor…'}<br /><small>Bu ekrandan çıkabilirsin, cevap hazırlanmaya devam eder.</small></span></div>}
          {err && <div className="card"><p className="error" role="alert">{err}</p>{!writing && <button className="link" onClick={() => ask(question, label)}>Yeniden dene</button>}</div>}

          {talk.length > 0 && !thinking && (
            <div className="row">
              <button className="btn" onClick={() => ask('Bunu daha basit, günlük bir dille anlatır mısın?', 'Daha basit anlat')}>Daha basit anlat</button>
              <button className="btn" onClick={() => ask('Biraz daha ayrıntı verir misin?', 'Daha ayrıntılı')}>Daha ayrıntılı</button>
            </div>
          )}

          {writing && !thinking && (
            <>
              <textarea value={text} onChange={(e) => setText(e.target.value)} autoFocus={!talk.length} aria-label="Soru"
                placeholder={kind === 'free' ? 'Sorunu yaz' : c.type === 'book' ? 'Anlamadığın cümleyi yapıştır ya da kavramı yaz' : 'Örn. Son sahnede neden geri döndü?'} />
              {kind === 'explain' && c.type === 'series' && ctx.seen.length > 0 && (
                <select value={ep} onChange={(e) => setEp(e.target.value)} aria-label="Hangi bölüm">
                  <option value="">Hangi bölümde? (isteğe bağlı)</option>
                  {ctx.seen.map((e) => <option key={e.id}>{e.season}. sezon {e.number}. bölüm</option>)}
                </select>
              )}
              {kind === 'explain' && c.type === 'book' && <input inputMode="numeric" value={page} onChange={(e) => setPage(e.target.value)} placeholder="Kaçıncı sayfada? (isteğe bağlı)" aria-label="Sayfa" />}
            </>
          )}
          {ai && writing && !thinking && <button className="btn primary block" disabled={!question} onClick={() => ask(question, label)}>{kind === 'explain' ? 'Açıkla' : 'Sor'}</button>}
          {!ai && (
            <>
              {!writing && <div className="card"><p className="prose">{question}</p></div>}
              <div style={{ display: 'grid', gap: 8 }}>
                <button className="btn primary block" onClick={() => go('chatgpt')} disabled={!question}>ChatGPT'ye sor</button>
                <button className="btn block" onClick={() => go('claude')} disabled={!question}>Claude'a sor</button>
                <button className="link" onClick={() => go('copy')} disabled={!question}>Soruyu kopyala</button>
              </div>
              {copied && <p className="small" role="status" style={{ margin: 0 }}>{copied}</p>}
              <p className="small muted" style={{ margin: 0 }}>Cevabı doğrudan burada görmek için <Link to="/ayarlar/yapay-zeka" onClick={onClose}>yapay zekâyı aç</Link>. Ücretsiz, bir kez yapılıyor.</p>
            </>
          )}
          <p className="limit"><Icon name="flag" size={17} /><span>{boundaryNote(c, ctx.boundary)}</span></p>
          {c.notes && writing && (
            <label className="row small" style={{ flexWrap: 'nowrap' }}>
              <input type="checkbox" checked={withNotes} onChange={(e) => setWithNotes(e.target.checked)} />Kendi notlarımı da gönder
            </label>
          )}
          {talk.length > 0 && <p className="source">Yapay zekâ yanılabilir. Cevaplar bu sayfada saklandı.</p>}
        </div>
      )}
    </Sheet>
  );
}

function SaveAnswer({ contentId, draft, onDone }: { contentId: string; draft: Draft; onDone: () => void }) {
  const [answer, setAnswer] = useState('');
  const [source, setSource] = useState('ChatGPT');
  return (
    <form className="stack" onSubmit={async (e) => {
      e.preventDefault();
      if (!answer.trim()) return;
      const t = now();
      await db.answers.add({ id: newId(), contentId, question: draft.question, answer: answer.trim(), spoilerBoundary: draft.boundary, source, createdAt: t, updatedAt: t });
      onDone();
    }}>
      <textarea value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Gelen cevabı buraya yapıştır" aria-label="Cevap" />
      <div className="row">
        <select className="pill-select" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Kaynak">
          {['ChatGPT', 'Claude', 'Gemini', 'Diğer'].map((s) => <option key={s}>{s}</option>)}
        </select>
        <button className="btn primary" disabled={!answer.trim()}>Kaydet</button>
        <button type="button" className="btn ghost" onClick={onDone}>Vazgeç</button>
      </div>
    </form>
  );
}
