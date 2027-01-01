import { useSyncExternalStore } from 'react';
import { db, newId, now } from '../db/db';
import type { AskKind } from './ask';
import { fetchJob, forgetJob, Offline, streamAI, type JobAnswer } from './server';
import type { Sources } from './sources';

/* Yapay zekâ cevapları ekrandan bağımsız hazırlanır: sayfa kapanınca sürer, uygulama kapanırsa sunucuda tamamlanır
   ve dönüşte alınır. Cevap kaydının kimliği işin kimliğidir; aynı cevap iki kez yazılmaz. */

export interface Job {
  id: string; contentId: string; title: string; kind: AskKind; question: string; boundary?: string;
  names: string[]; at: number; status: 'running' | 'done' | 'error'; text: string; error?: string;
}
type Saved = Omit<Job, 'status' | 'text' | 'error'>;

const KEY = 'askJobs';
/** Sunucunun en uzun çalışma süresinden biraz fazla; sonrasında cevap gelmeyecek demektir. */
const GIVE_UP = 140_000;

let jobs: Job[] = [];
const subs = new Set<() => void>();
const aborts = new Map<string, AbortController>();
const emit = (next: Job[]) => { jobs = next; subs.forEach((f) => f()); };
const patch = (id: string, p: Partial<Job>) => emit(jobs.map((j) => (j.id === id ? { ...j, ...p } : j)));
const find = (id: string) => jobs.find((j) => j.id === id);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const getJobs = () => jobs;
export const useJobs = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, getJobs);

/* ---------- Haber verme: cevabın ekranı açık değilse alt tarafta bildirilir ---------- */
const open = new Set<string>();
const viewKey = (contentId: string, kind: AskKind) => `${contentId}/${kind}`;
export function watchJobs(contentId: string, kind: AskKind) { const k = viewKey(contentId, kind); open.add(k); return () => { open.delete(k); }; }
const notices = new Set<(j: Job) => void>();
export function onNotice(f: (j: Job) => void) { notices.add(f); return () => { notices.delete(f); }; }
const notify = (j: Job) => { if (!open.has(viewKey(j.contentId, j.kind))) notices.forEach((f) => f(j)); };

/* ---------- Yarım kalanların cihazdaki listesi ---------- */
const saved = async () => ((await db.local.get(KEY))?.value as Saved[] | undefined) ?? [];
const edit = (f: (l: Saved[]) => Saved[]) => db.transaction('rw', db.local, async () => { await db.local.put({ key: KEY, value: f(await saved()) }); });

async function finish(id: string, r: JobAnswer) {
  const j = find(id);
  if (!j || j.status !== 'running') return;
  const answer = r.answer?.trim();
  const end: Partial<Job> = answer ? { status: 'done', text: answer } : { status: 'error', error: r.error ?? 'Cevap yarıda kaldı. Yeniden dene.' };
  if (answer) {
    const t = now();
    // İçerik bu arada silindiyse cevabı geri getirme
    if (await db.contents.get(j.contentId)) await db.answers.put({ id, contentId: j.contentId, question: j.question, answer, spoilerBoundary: j.boundary, source: [!r.model || /gemini/i.test(r.model) ? 'Gemini' : r.model, ...j.names].join(', '), createdAt: t, updatedAt: t });
  }
  if (find(id)?.status !== 'running') return;
  patch(id, end);
  await edit((l) => l.filter((x) => x.id !== id));
  notify(find(id)!);
  void forgetJob(id);
}

/** Bağlantısı kopan işin cevabını sunucudan bekler. */
async function recover(id: string) {
  for (;;) {
    const j = find(id);
    if (!j || j.status !== 'running') return;
    const late = Date.now() - j.at > GIVE_UP;
    try {
      const r = await fetchJob(id);
      if (!r.waiting) return await finish(id, r);
      if (late) return await finish(id, { error: 'Cevap yarıda kaldı. Yeniden dene.' });
    } catch (e) {
      if (!(e instanceof Offline)) return finish(id, { error: (e as Error).message });
      // İnternet yokken vazgeçme; bağlantı gelince yeniden bakılır
    }
    await wait(late ? 15000 : 2500);
  }
}

async function run(id: string, prepare: () => Promise<{ prompt: string; sources: Sources }>) {
  try {
    const { prompt, sources } = await prepare();
    patch(id, { names: sources.names, at: Date.now() });
    const { status: _s, text: _t, error: _e, ...rest } = find(id)!;
    await edit((l) => [...l, rest]);
    const stop = new AbortController();
    aborts.set(id, stop);
    let r: JobAnswer;
    try { r = await streamAI(id, prompt, stop.signal, (text) => patch(id, { text })); } catch (e) {
      if (e instanceof Offline) return await recover(id);
      throw e;
    } finally { aborts.delete(id); }
    await finish(id, r);
  } catch (e) { await finish(id, { error: (e as Error).message }); }
}

export function startJob(j: Pick<Job, 'contentId' | 'title' | 'kind' | 'question' | 'boundary'>, prepare: () => Promise<{ prompt: string; sources: Sources }>): string {
  const id = newId();
  // Aynı sorunun eski hatası yenisiyle birlikte görünmesin
  emit([...jobs.filter((x) => !(x.status === 'error' && x.contentId === j.contentId && x.kind === j.kind)), { ...j, id, names: [], at: Date.now(), status: 'running', text: '' }]);
  void run(id, prepare);
  return id;
}

let started = false;
/** Uygulama açılınca yarım kalanları toplar; arkadan öne gelince donmuş bağlantıları bırakıp sonucu sunucudan alır. */
export async function resumeJobs() {
  if (started) return;
  started = true;
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 4000) aborts.forEach((a) => a.abort());
  });
  const left = (await saved()).filter((s) => !find(s.id));
  if (!left.length) return;
  emit([...jobs, ...left.map((s) => ({ ...s, status: 'running' as const, text: '' }))]);
  left.forEach((s) => void recover(s.id));
}
