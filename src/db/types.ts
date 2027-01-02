export type ContentType = 'book' | 'film' | 'series' | 'documentary' | 'article' | 'podcast';
export type Status = 'planned' | 'in_progress' | 'completed' | 'dropped';

export const CONTENT_TYPES: Record<ContentType, string> = {
  book: 'Kitap',
  film: 'Film',
  series: 'Dizi',
  documentary: 'Belgesel',
  article: 'Makale',
  podcast: 'Podcast',
};

export const STATUSES: Record<Status, string> = {
  planned: 'Planlandı',
  in_progress: 'Devam ediyor',
  completed: 'Tamamlandı',
  dropped: 'Yarım bırakıldı',
};

export interface Content {
  id: string;
  type: ContentType;
  title: string;
  creator?: string; // yazar / yönetmen / yapımcı
  year?: number;
  genre?: string;
  platform?: string;
  cast?: string;
  status: Status;
  progress: number; // 0–100
  rating?: number; // 1–10, boş = puansız
  notes?: string;
  url?: string;
  coverUrl?: string;
  /** Yabancı yapımlarda özgün ad (title Türkçe ad olarak kalır) */
  originalTitle?: string;
  /** Dizi yayın bilgisi (TMDB) */
  airing?: Airing;
  externalIds?: { tmdb?: string; isbn?: string };
  /** Platform bilgisinin kontrol edildiği tarih (YYYY-MM-DD) ve kaynağı */
  platformCheckedAt?: string;
  duration?: number; // dakika
  startDate?: string; // YYYY-MM-DD
  endDate?: string;
  createdAt: string;
  updatedAt: string;
}

export type BookFormat = 'physical' | 'kindle' | 'digital' | 'audio';
export const BOOK_FORMATS: Record<BookFormat, string> = {
  physical: 'Fiziksel',
  kindle: 'Kindle',
  digital: 'Dijital',
  audio: 'Sesli',
};

export interface BookEdition {
  id: string;
  contentId: string;
  format: BookFormat;
  isbn?: string;
  shelf?: string;
  pagesTotal?: number;
  pagesRead?: number;
}

export interface Quote {
  id: string;
  contentId: string;
  text: string;
  location?: string;
  createdAt: string;
}

export interface Episode {
  id: string;
  contentId: string;
  season: number;
  number: number;
  title?: string;
}

export interface WatchEvent {
  id: string;
  contentId: string;
  episodeId: string;
  date: string; // ISO
  minutes?: number;
}

export type Cadence = 'monthly' | 'yearly' | 'free';
export type SubStatus = 'active' | 'paused' | 'cancelled';
export const CADENCES: Record<Cadence, string> = { monthly: 'Aylık', yearly: 'Yıllık', free: 'Ücretsiz' };
export const SUB_STATUSES: Record<SubStatus, string> = { active: 'Aktif', paused: 'Durduruldu', cancelled: 'İptal' };

export interface Subscription {
  id: string;
  name: string;
  amount: number | null; // null = bilinmiyor (sıfır değil)
  currency: string; // TRY, USD, EUR
  cadence: Cadence;
  nextRenewal?: string;
  plan?: string;
  url?: string;
  status: SubStatus;
  createdAt: string;
  updatedAt: string;
}

export const KNOWLEDGE_CATEGORIES = [
  'Tarih', 'Coğrafya', 'Bilim', 'Sanat', 'Teknoloji', 'Felsefe', 'Din',
  'Ekonomi', 'Kişiler', 'Mitoloji', 'Mimari', 'Spor', 'Diğer',
] as const;

export interface Knowledge {
  id: string;
  category: string;
  title: string;
  question?: string;
  answer?: string;
  sources: string[];
  tags: string[];
  relatedContentIds: string[];
  createdAt: string;
  updatedAt: string;
}

/** Gönderide geçen film, dizi ya da kitap. */
export interface PostItem { type: 'film' | 'series' | 'book'; title: string; local?: string; creator?: string; year?: number; why?: string; tmdbId?: number; poster?: string }
export interface Chapter { time?: string; title: string; summary?: string }
/** Video ya da podcast özetinin ayrıntıları. */
export interface TalkDetail {
  /** Akılda kalması gerekenler */
  points?: string[];
  tips?: string[];
  /** Geçen adlar, tarihler ve kavramlar */
  facts?: { label: string; value: string }[];
  chapters?: Chapter[];
  /** Tartışmalı konularda konuşmacının yorumu ve farklı görüşlerin bulunduğu noktalar */
  view?: { stance?: string; contested?: string[] };
}
export type PostSource = 'youtube' | 'instagram' | 'podcast' | 'other';
/** Öneri çıkarılan sosyal medya gönderisi. `items` yoksa henüz incelenmemiştir. */
export interface Post {
  id: string;
  source: PostSource;
  url?: string;
  /** Bağlantı dışında yapıştırılan metin */
  text?: string;
  title?: string;
  /** Küçük kapak: adres ya da küçültülmüş görüntü (data:) */
  thumb?: string;
  summary?: string;
  items?: PostItem[];
  detail?: TalkDetail;
  /** Kanal ya da podcast adı, konu ve dakika olarak süre */
  channel?: string;
  topic?: string;
  minutes?: number;
  /** Kaydet'te kalması gereken kayıt (oyun, gezi, ürün…); hiçbir listede gösterilmez */
  aside?: boolean;
  /** Kaydet'ten gelen gönderide burada listeden çıkarılanlar; eşitlemede geri gelmez */
  removed?: PostItem[];
  /** Son inceleme ve Kaydet'e son gönderim; ilki yeniyse yeniden gönderilir */
  scannedAt?: string;
  sentAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Setting {
  key: string;
  value: unknown;
}

/** Bir içerik hakkında sorulan soru ve kaydedilen cevap (AI ya da başka kaynak). */
export interface Answer {
  id: string;
  contentId: string;
  question: string;
  answer: string;
  /** Soru sorulduğunda geçerli spoiler sınırı, ör. "S01B05" ya da "%40" */
  spoilerBoundary?: string;
  source?: string; // ChatGPT, Claude, Diğer
  createdAt: string;
  updatedAt: string;
}

/** Bilgi kartı tekrar durumu (id = knowledge id). */
export interface Review {
  id: string;
  due: string; // YYYY-MM-DD
  interval: number; // gün
  ease: number;
  reps: number;
  lapses: number;
  lastReviewed?: string;
}

export interface AirEp { date: string; season: number; episode: number }
export interface Airing {
  status?: string; // Returning Series, Ended, Canceled, In Production…
  next?: AirEp;
  lastAired?: AirEp;
  /** Sıradaki sezonda tarihi açıklanmış yaklaşan bölümler */
  upcoming?: (AirEp & { name?: string })[];
  checkedAt: string;
}

export interface Collection { id: string; name: string; description?: string; createdAt: string; updatedAt: string }
/** id = `${collectionId}:${contentId}` (aynı içerik bir listeye bir kez girer) */
export interface CollectionItem { id: string; collectionId: string; contentId: string; addedAt: string }
