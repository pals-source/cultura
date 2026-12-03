import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { confirmDelete, Field, Sheet } from '../components/ui';
import { db, newId, now } from '../db/db';
import { KNOWLEDGE_CATEGORIES, type Knowledge } from '../db/types';
import { formatDate, matches } from '../lib/text';
import ReviewSession, { isCard, useDueCount } from '../components/Review';

const splitList = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

export default function KnowledgePage() {
  const items = useLiveQuery(() => db.knowledge.orderBy('updatedAt').reverse().toArray(), []);
  const contents = useLiveQuery(() => db.contents.toArray(), []) ?? [];
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [editing, setEditing] = useState<Knowledge | 'new' | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<'notes' | 'cards'>(() => (location.hash.includes('kartlar') ? 'cards' : 'notes'));
  const due = useDueCount();
  if (!items) return null;

  const usedCats = KNOWLEDGE_CATEGORIES.filter((c) => items.some((k) => k.category === c));
  const shown = items.filter((k) => (!cat || k.category === cat) &&
    matches(q, k.title, k.question, k.answer, k.category, k.tags.join(' '), k.sources.join(' ')));
  const titleOf = (id: string) => contents.find((c) => c.id === id)?.title;

  return (
    <section>
      <h1>Bilgi</h1>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'notes'} className={tab === 'notes' ? 'on' : ''} onClick={() => setTab('notes')}>Notlar</button>
        <button role="tab" aria-selected={tab === 'cards'} className={tab === 'cards' ? 'on' : ''} onClick={() => setTab('cards')}>
          Kartlar{due ? ` (${due})` : ''}
        </button>
      </div>
      {tab === 'cards' ? <ReviewSession /> : <>
      <input className="search" type="search" placeholder="Bilgi notlarında ara…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Bilgi ara" />
      {usedCats.length > 0 && (
        <div className="chips">
          <button className={'chip' + (!cat ? ' on' : '')} onClick={() => setCat('')}>Tümü</button>
          {usedCats.map((c) => (
            <button key={c} className={'chip' + (cat === c ? ' on' : '')} onClick={() => setCat(cat === c ? '' : c)}>{c}</button>
          ))}
        </div>
      )}
      {items.length === 0 ? (
        <div className="card empty">Öğrendiğin bilgileri soru–cevap ya da not olarak kaydet. Sağ alttaki <b>+</b> ile başla.</div>
      ) : shown.length === 0 ? (
        <p className="empty">Eşleşen not yok.</p>
      ) : (
        <div className="list">
          {shown.map((k) => (
            <div key={k.id} className="card">
              <button className="spread" onClick={() => setOpen(open === k.id ? null : k.id)} aria-expanded={open === k.id}
                style={{ all: 'unset', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', width: '100%', gap: 12 }}>
                <span>
                  <span className="item-title">{k.title}</span>
                  <span className="row small muted" style={{ marginTop: 4 }}>
                    <span className="badge">{k.category}</span>
                    {isCard(k) && <span className="badge gold">Kart</span>}
                    {k.tags.map((t) => <span key={t}>#{t}</span>)}
                  </span>
                </span>
                <span className="muted">{open === k.id ? '▴' : '▾'}</span>
              </button>
              {open === k.id && (
                <div style={{ marginTop: 10 }}>
                  {k.question && <p style={{ margin: '0 0 6px' }}><b>S:</b> {k.question}</p>}
                  {k.answer && <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{k.question ? <b>C: </b> : null}{k.answer}</p>}
                  {k.sources.length > 0 && (
                    <div className="small" style={{ marginTop: 8 }}>
                      Kaynak: {k.sources.map((s, i) => (
                        <span key={i}>{i > 0 && ', '}{/^https?:\/\//.test(s) ? <a href={s} target="_blank" rel="noreferrer">{new URL(s).hostname}</a> : s}</span>
                      ))}
                    </div>
                  )}
                  {k.relatedContentIds.length > 0 && (
                    <div className="small muted">İlgili: {k.relatedContentIds.map(titleOf).filter(Boolean).join(', ')}</div>
                  )}
                  <div className="spread small muted" style={{ marginTop: 8 }}>
                    <span>{formatDate(k.updatedAt)}</span>
                    <button className="btn" onClick={() => setEditing(k)}>Düzenle</button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      </>}
      <button className="fab" aria-label="Yeni bilgi" onClick={() => setEditing('new')}>+</button>
      {editing && <KnowledgeForm initial={editing === 'new' ? undefined : editing} defaultCat={cat} onClose={() => setEditing(null)} />}
    </section>
  );
}

function KnowledgeForm({ initial, defaultCat, onClose }: { initial?: Knowledge; defaultCat?: string; onClose: () => void }) {
  const contents = useLiveQuery(() => db.contents.toArray(), []) ?? [];
  const [f, setF] = useState({
    title: initial?.title ?? '',
    category: initial?.category ?? (defaultCat || 'Tarih'),
    question: initial?.question ?? '',
    answer: initial?.answer ?? '',
    sources: initial?.sources.join('\n') ?? '',
    tags: initial?.tags.join(', ') ?? '',
    related: initial?.relatedContentIds ?? [],
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.title.trim()) return;
    const t = now();
    await db.knowledge.put({
      id: initial?.id ?? newId(),
      title: f.title.trim(),
      category: f.category,
      question: f.question.trim() || undefined,
      answer: f.answer.trim() || undefined,
      sources: splitList(f.sources),
      tags: splitList(f.tags).map((x) => x.replace(/^#/, '')),
      relatedContentIds: f.related,
      createdAt: initial?.createdAt ?? t,
      updatedAt: t,
    });
    onClose();
  }

  return (
    <Sheet title={initial ? 'Bilgiyi düzenle' : 'Yeni bilgi'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label="Başlık" wide><input value={f.title} onChange={set('title')} required autoFocus={!initial} /></Field>
        <Field label="Kategori" wide>
          <select value={f.category} onChange={set('category')}>{KNOWLEDGE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
        </Field>
        <Field label="Soru (doldurursan bilgi kartı olur)" wide><input value={f.question} onChange={set('question')} /></Field>
        <Field label="Cevap / not" wide><textarea value={f.answer} onChange={set('answer')} /></Field>
        <Field label="Kaynaklar (her satıra bir)" wide><textarea style={{ minHeight: 60 }} value={f.sources} onChange={set('sources')} /></Field>
        <Field label="Etiketler (virgülle)" wide><input value={f.tags} onChange={set('tags')} placeholder="osmanlı, 16. yüzyıl" /></Field>
        {contents.length > 0 && (
          <Field label="İlgili içerik" wide>
            <select multiple value={f.related} style={{ minHeight: 100 }}
              onChange={(e) => setF({ ...f, related: [...e.target.selectedOptions].map((o) => o.value) })}>
              {contents.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </Field>
        )}
        <div className="field wide row">
          <button className="btn primary">Kaydet</button>
          {initial && (
            <button type="button" className="btn danger" onClick={async () => {
              if (confirmDelete('Bu bilgi notu')) { await db.knowledge.delete(initial.id); onClose(); }
            }}>Sil</button>
          )}
        </div>
      </form>
    </Sheet>
  );
}
