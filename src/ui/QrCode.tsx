import { useMemo } from 'react';
import { encodeQr, qrSvgPath } from '../lib/qr';

/** Crisp vector QR (prints sharp at any size). `size` is any CSS length. */
export function QrCode({ value, size = '26mm', label }: { value: string; size?: string; label?: string }) {
  const { d, size: n } = useMemo(() => qrSvgPath(encodeQr(value)), [value]);
  return (
    <svg viewBox={`0 0 ${n} ${n}`} width={size} height={size} shapeRendering="crispEdges" role="img" aria-label={label ?? 'Kod QR'}
      style={{ display: 'block', background: '#fff' }}>
      <path d={d} fill="#000" />
    </svg>
  );
}
