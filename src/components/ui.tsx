import { type ReactNode, useEffect, useRef } from 'react';

export function Progress({ value }: { value: number }) {
  return (
    <div className="progress" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ width: `${value}%` }} />
    </div>
  );
}

export function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={'field' + (wide ? ' wide' : '')}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Chips<T extends string>({
  value, options, onChange, all,
}: { value: T | ''; options: Record<T, string>; onChange: (v: T | '') => void; all?: string }) {
  return (
    <div className="chips" role="group">
      {all && (
        <button type="button" className={'chip' + (value === '' ? ' on' : '')} onClick={() => onChange('')}>
          {all}
        </button>
      )}
      {(Object.keys(options) as T[]).map((k) => (
        <button key={k} type="button" className={'chip' + (value === k ? ' on' : '')} aria-pressed={value === k}
          onClick={() => onChange(value === k && all ? '' : k)}>
          {options[k]}
        </button>
      ))}
    </div>
  );
}

/** Basit modal sayfa (iOS'ta tam ekran sheet gibi). */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className="sheet" onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header className="sheet-head">
        <h2>{title}</h2>
        <button type="button" className="btn ghost" onClick={onClose} aria-label="Kapat">✕</button>
      </header>
      <div className="sheet-body">{children}</div>
    </dialog>
  );
}

export function confirmDelete(what: string) {
  return window.confirm(`${what} silinsin mi? Bu işlem geri alınamaz.`);
}

export const numOrUndef = (v: string) => (v.trim() === '' ? undefined : Number(v.replace(',', '.')));
