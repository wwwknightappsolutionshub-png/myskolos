import { type ReactNode } from 'react';

export function formatNaira(kobo: number | null | undefined): string {
  if (kobo == null) return '—';
  return `₦${(kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function nairaToKobo(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

export function StoreModal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="ms-led-modal-root">
      <button type="button" className="ms-led-modal-backdrop" aria-label="Close" onClick={onClose} />
      <div className={wide ? 'ms-led-modal ms-transport-modal-setup' : 'ms-led-modal ms-transport-modal'} role="dialog" aria-modal="true">
        <div className="ms-led-modal-head">
          <h2>{title}</h2>
          <button type="button" className="ms-led-modal-close" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="ms-led-modal-body">{children}</div>
      </div>
    </div>
  );
}
