import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { onNotice, resumeJobs, type Job } from '../lib/jobs';
import { refreshFollows } from '../lib/follows';
import { resumeScans, syncSaved } from '../lib/posts';
import { getSyncState, subscribeSync } from '../lib/sync';
import Icon from './Icon';

/** Başka bir ekrandayken hazır olan cevabı haber verir. */
export default function JobNotice() {
  const [job, setJob] = useState<Job | null>(null);
  useEffect(() => { const off = onNotice(setJob); void resumeJobs(); void resumeScans(); return off; }, []);
  // Kaydet ile her senkrondan sonra eşitlenir; böylece başka cihazda silinen geri gelmez, gönderilmiş olan yeniden gönderilmez
  useEffect(() => { const go = () => { void syncSaved(); if (getSyncState().status === 'ok') refreshFollows().catch(() => {}); }; go(); return subscribeSync(go); }, []);
  useEffect(() => { if (!job) return; const t = setTimeout(() => setJob(null), 12000); return () => clearTimeout(t); }, [job]);
  return (
    <div className="job-notice-wrap" role="status">
      {job && (
        <div className="job-notice" key={job.id}>
          <Link to={`/arsiv/${job.contentId}`} state={job.status === 'done' ? { answer: job.id } : undefined} onClick={() => setJob(null)}>
            <b>{job.title}</b><span>{job.status === 'done' ? `${job.question}: cevap hazır` : 'Cevap alınamadı'}</span>
          </Link>
          <button type="button" className="close-btn" aria-label="Kapat" onClick={() => setJob(null)}><Icon name="close" size={16} /></button>
        </div>
      )}
    </div>
  );
}
