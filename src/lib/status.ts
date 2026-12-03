import { STATUSES, type Content, type ContentType, type Status } from '../db/types';

const VIDEO_T: ContentType[] = ['film', 'series', 'documentary'];
const LISTEN_T: ContentType[] = ['podcast'];

export function verbs(t: ContentType | '') {
  if (VIDEO_T.includes(t as ContentType)) return { in_progress: 'İzleniyor', completed: 'İzlendi', planned: 'İzlenecek' };
  if (t === 'book' || t === 'article') return { in_progress: 'Okunuyor', completed: 'Okundu', planned: 'Okunacak' };
  if (LISTEN_T.includes(t as ContentType)) return { in_progress: 'Dinleniyor', completed: 'Dinlendi', planned: 'Dinlenecek' };
  return { in_progress: STATUSES.in_progress, completed: STATUSES.completed, planned: STATUSES.planned };
}

export function statusLabel(c: Pick<Content, 'type' | 'status'>) {
  return c.status === 'dropped' ? STATUSES.dropped : verbs(c.type)[c.status];
}


/** Türe göre durum seçenekleri (İzleniyor / Okunuyor …). */
export function statusOptions(t: ContentType): Record<Status, string> {
  const v = verbs(t);
  return { planned: v.planned, in_progress: v.in_progress, completed: v.completed, dropped: STATUSES.dropped };
}
