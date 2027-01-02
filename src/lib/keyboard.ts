/* iOS klavyeyi sayfanın üstüne bindirir ve sayfayı yukarı iter; alttan açılan sayfanın başı (arama çubuğu) ekrandan çıkar.
   Klavye açıkken görünen alanın yeri CSS'e verilir, .sheet tam o alana yerleşir. */

const EDITABLE = 'input, textarea, select, [contenteditable]';

export function watchKeyboard(): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  const root = document.documentElement;
  let full = vv.height, width = vv.width;
  let raf = 0;
  const apply = () => {
    raf = 0;
    if (Math.abs(vv.width - width) > 1) { width = vv.width; full = vv.height; } // döndürme
    full = Math.max(full, vv.height);
    const open = vv.scale < 1.02 && full - vv.height > 120 && !!document.activeElement?.matches(EDITABLE);
    const was = root.classList.contains('kb-open');
    root.classList.toggle('kb-open', open);
    if (!open) return;
    root.style.setProperty('--vv-top', `${vv.offsetTop}px`);
    root.style.setProperty('--vv-height', `${vv.height}px`);
    // Alan küçülünce yazılan kutu klavyenin altında kalmasın
    if (!was && document.activeElement?.closest('.sheet-body')) document.activeElement.scrollIntoView({ block: 'center' });
  };
  const queue = () => { raf ||= requestAnimationFrame(apply); };
  vv.addEventListener('resize', queue);
  vv.addEventListener('scroll', queue);
  document.addEventListener('focusin', queue);
  document.addEventListener('focusout', queue);
  return () => {
    cancelAnimationFrame(raf);
    vv.removeEventListener('resize', queue);
    vv.removeEventListener('scroll', queue);
    document.removeEventListener('focusin', queue);
    document.removeEventListener('focusout', queue);
    root.classList.remove('kb-open');
  };
}
