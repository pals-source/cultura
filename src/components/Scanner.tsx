import { useEffect, useRef, useState } from 'react';
import { cleanIsbn } from '../lib/books';
import { Sheet } from './ui';

/** Kamerayla ISBN (EAN-13) barkodu okur. iOS Safari dahil çalışır (ZXing). */
export default function Scanner({ onResult, onClose }: { onResult: (isbn: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  const [manual, setManual] = useState('');

  useEffect(() => {
    let stop: (() => void) | undefined;
    let done = false;
    (async () => {
      try {
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
          import('@zxing/browser'), import('@zxing/library'),
        ]);
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A]);
        const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 });
        const controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false },
          video.current!,
          (res) => {
            if (!res || done) return;
            const isbn = cleanIsbn(res.getText());
            if (!isbn) return; // kitap barkodu değil (ör. fiyat etiketi)
            done = true;
            navigator.vibrate?.(60);
            controls.stop();
            onResult(isbn);
          },
        );
        stop = () => controls.stop();
        if (done) controls.stop();
      } catch (e) {
        const name = (e as Error).name;
        setErr(
          name === 'NotAllowedError' ? 'Kamera izni verilmedi. Ayarlar → Safari → Kamera bölümünden izin verebilirsin.' :
          name === 'NotFoundError' ? 'Bu cihazda kamera bulunamadı.' :
          'Kamera açılamadı. ISBN numarasını elle girebilirsin.',
        );
      }
    })();
    return () => { done = true; stop?.(); };
  }, [onResult]);

  return (
    <Sheet title="Barkod tara" onClose={onClose}>
      {err ? <p style={{ color: 'var(--danger)' }}>{err}</p> : (
        <>
          <div className="scanner">
            <video ref={video} playsInline muted autoPlay />
            <div className="scan-line" />
          </div>
          <p className="small muted">Kitabın arka kapağındaki ISBN barkodunu çerçeveye getir.</p>
        </>
      )}
      <form className="row" onSubmit={(e) => { e.preventDefault(); const i = cleanIsbn(manual); if (i) onResult(i); }}>
        <input style={{ flex: 1, width: 'auto' }} inputMode="numeric" placeholder="ISBN'i elle gir" value={manual} onChange={(e) => setManual(e.target.value)} />
        <button className="btn" disabled={!cleanIsbn(manual)}>Ara</button>
      </form>
    </Sheet>
  );
}
