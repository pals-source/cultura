import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { confirmDelete, Field, IconButton, numOrUndef, PageHeader, Sheet } from '../components/ui';
import { db, newId, now } from '../db/db';
import { CADENCES, SUB_STATUSES, type Cadence, type Subscription, type SubStatus } from '../db/types';
import { daysUntil, money, monthly, summarize, upcomingRenewal } from '../lib/money';
import { formatDate } from '../lib/text';

const PLATFORMS = ['Netflix', 'HBO Max', 'Disney+', 'Apple TV+', 'TOD', 'YouTube Premium', 'PuhuTV', 'Amazon Prime', 'Spotify'];
const CURRENCIES = ['TRY', 'USD', 'EUR', 'GBP'];

export default function Subscriptions() {
  const subs = useLiveQuery(() => db.subscriptions.toArray(), []);
  const [editing, setEditing] = useState<Subscription | 'new' | null>(null);
  if (!subs) return null;
  const sum = summarize(subs);
  const order: SubStatus[] = ['active', 'paused', 'cancelled'];
  const sorted = [...subs].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.name.localeCompare(b.name, 'tr'));

  return (
    <section className="stack">
      <PageHeader title="Üyelikler" back={{ to: '/profil', label: 'Geri' }} actions={<IconButton icon="plus" label="Yeni üyelik" onClick={() => setEditing('new')} />} />
      <div className="card">
        <div className="muted small">Aylık toplam (aktif)</div>
        {Object.keys(sum.byCurrency).length === 0 ? (
          <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>—</div>
        ) : (
          Object.entries(sum.byCurrency).map(([cur, v]) => (
            <div key={cur} style={{ fontSize: '1.5rem', fontWeight: 700 }}>
              {money(v, cur)} <span className="muted small" style={{ fontWeight: 400 }}>/ ay · {money(v * 12, cur)} / yıl</span>
            </div>
          ))
        )}
        {Object.keys(sum.byCurrency).length > 1 && <div className="small muted">Farklı para birimleri kur bilgisi olmadan toplanmaz.</div>}
        {sum.unknown > 0 && <div className="small muted">{sum.unknown} üyeliğin ücreti bilinmiyor, toplama dahil değil.</div>}
        {sum.free > 0 && <div className="small muted">{sum.free} ücretsiz erişim.</div>}
      </div>

      {subs.length === 0 ? (
        <div className="card empty">Henüz üyelik yok. Netflix, Disney+ gibi platformları ekleyip aylık maliyetini gör.</div>
      ) : (
        <div className="list">
          {sorted.map((s) => {
            const m = monthly(s);
            const next = s.status === 'active' ? upcomingRenewal(s) : undefined;
            const days = next ? daysUntil(next) : undefined;
            return (
              <button key={s.id} className="card item" style={{ border: 0, textAlign: 'left', font: 'inherit', color: 'inherit', cursor: 'pointer', opacity: s.status === 'active' ? 1 : .65 }}
                onClick={() => setEditing(s)}>
                <div className="spread">
                  <span className="item-title">{s.name}</span>
                  <b>{s.cadence === 'free' ? 'Ücretsiz' : s.amount === null ? 'Ücret ?' : money(s.amount, s.currency)}</b>
                </div>
                <div className="row small muted" style={{ marginTop: 4 }}>
                  <span className="badge">{SUB_STATUSES[s.status]}</span>
                  <span>{CADENCES[s.cadence]}</span>
                  {s.plan && <span>· {s.plan}</span>}
                  {s.cadence === 'yearly' && m !== null && <span>· aylık {money(m, s.currency)}</span>}
                </div>
                {next && (
                  <div className="small" style={{ marginTop: 4, color: days !== undefined && days <= 7 ? 'var(--accent)' : undefined }}>
                    Yenileme: {formatDate(next)} {days === 0 ? '(bugün)' : days !== undefined ? `(${days} gün)` : ''}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
      {editing && <SubForm initial={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function SubForm({ initial, onClose }: { initial?: Subscription; onClose: () => void }) {
  const [f, setF] = useState({
    name: initial?.name ?? '',
    amount: initial?.amount?.toString() ?? '',
    currency: initial?.currency ?? 'TRY',
    cadence: initial?.cadence ?? 'monthly',
    nextRenewal: initial?.nextRenewal ?? '',
    plan: initial?.plan ?? '',
    url: initial?.url ?? '',
    status: initial?.status ?? 'active',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) return;
    const t = now();
    const amt = numOrUndef(f.amount);
    await db.subscriptions.put({
      id: initial?.id ?? newId(),
      name: f.name.trim(),
      amount: amt === undefined || Number.isNaN(amt) ? null : amt,
      currency: f.currency,
      cadence: f.cadence as Cadence,
      nextRenewal: f.nextRenewal || undefined,
      plan: f.plan.trim() || undefined,
      url: f.url.trim() || undefined,
      status: f.status as SubStatus,
      createdAt: initial?.createdAt ?? t,
      updatedAt: t,
    });
    onClose();
  }

  return (
    <Sheet title={initial ? initial.name : 'Yeni üyelik'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label="Platform" wide>
          <input value={f.name} onChange={set('name')} list="sub-platforms" required autoFocus={!initial} />
          <datalist id="sub-platforms">{PLATFORMS.map((p) => <option key={p} value={p} />)}</datalist>
        </Field>
        <Field label="Dönem">
          <select value={f.cadence} onChange={set('cadence')}>
            {Object.entries(CADENCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Durum">
          <select value={f.status} onChange={set('status')}>
            {Object.entries(SUB_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        {f.cadence !== 'free' && (
          <>
            <Field label="Ücret (boş = bilinmiyor)"><input inputMode="decimal" value={f.amount} onChange={set('amount')} /></Field>
            <Field label="Para birimi">
              <select value={f.currency} onChange={set('currency')}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
            </Field>
            <Field label="Sonraki yenileme"><input type="date" value={f.nextRenewal} onChange={set('nextRenewal')} /></Field>
          </>
        )}
        <Field label="Paket"><input value={f.plan} onChange={set('plan')} placeholder="Standart, Aile…" /></Field>
        <Field label="Bağlantı" wide><input type="url" value={f.url} onChange={set('url')} placeholder="https://" /></Field>
        <div className="field wide row">
          <button className="btn primary">Kaydet</button>
          {initial?.url && <a className="btn" href={initial.url} target="_blank" rel="noreferrer">Siteyi aç</a>}
          {initial && (
            <button type="button" className="btn danger" onClick={async () => {
              if (confirmDelete(`“${initial.name}” üyeliği`)) { await db.subscriptions.delete(initial.id); onClose(); }
            }}>Sil</button>
          )}
        </div>
      </form>
    </Sheet>
  );
}
