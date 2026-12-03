import { displayTitle } from '../lib/text';

/** Özgün ad kalın, Türkçe karşılığı altında ince. */
export default function Title({ c, as = 'span', className = 'item-title' }: { c: { title: string; originalTitle?: string }; as?: 'span' | 'h1'; className?: string }) {
  const t = displayTitle(c);
  const Tag = as;
  return (
    <Tag className={className} style={as === 'h1' ? { margin: '6px 0 0' } : undefined}>
      {t.main}
      {t.sub && <span className="subtitle">{t.sub}</span>}
    </Tag>
  );
}
