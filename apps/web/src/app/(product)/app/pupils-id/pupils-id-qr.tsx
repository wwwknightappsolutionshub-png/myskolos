'use client';

import { useEffect, useState } from 'react';

type Props = {
  value: string;
  size?: number;
  className?: string;
  title?: string;
};

/** Client-side QR as a data-URL PNG for print-safe ID cards. */
export function PupilsIdQr({ value, size = 96, className, title }: Props) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const QR = await import('qrcode');
        const url = await QR.toDataURL(value, {
          errorCorrectionLevel: 'M',
          margin: 1,
          width: size * 2,
          color: { dark: '#00203f', light: '#ffffff' },
        });
        if (!cancelled) setSrc(url);
      } catch {
        if (!cancelled) setSrc(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [value, size]);

  if (!src) {
    return (
      <div
        className={className}
        style={{ width: size, height: size }}
        aria-label={title ?? 'QR code loading'}
      />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      width={size}
      height={size}
      alt={title ?? 'Student ID QR code'}
      className={className}
    />
  );
}
