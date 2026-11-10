/** Default MySkolOS mark (connected pathways). OD-20 final logo remains OPEN. */
export const BRAND_MARK_SRC = '/pwa/icon-192.png';

export function BrandMark({
  size = 32,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <img
      className={className}
      src={BRAND_MARK_SRC}
      alt=""
      width={size}
      height={size}
      decoding="async"
    />
  );
}
