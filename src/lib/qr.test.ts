import { describe, expect, it } from 'vitest';
import jsQR from 'jsqr';
import { dataCodewords, encodeQr, qrSvgPath, rawCodewords, type QrMatrix } from './qr';

/** Rasterise with a quiet zone and decode with an independent decoder (jsQR). */
function decode(m: QrMatrix, scale = 4): string | null {
  const quiet = 4;
  const size = (m.length + quiet * 2) * scale;
  const px = new Uint8ClampedArray(size * size * 4).fill(255);
  m.forEach((row, y) => row.forEach((dark, x) => {
    if (!dark) return;
    for (let dy = 0; dy < scale; dy++) {
      for (let dx = 0; dx < scale; dx++) {
        const i = (((y + quiet) * scale + dy) * size + (x + quiet) * scale + dx) * 4;
        px[i] = px[i + 1] = px[i + 2] = 0;
      }
    }
  }));
  return jsQR(px, size, size)?.data ?? null;
}

describe('QR encoder', () => {
  it('capacity tables match the standard (level M)', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(rawCodewords)).toEqual([26, 44, 70, 100, 134, 172, 196, 242, 292, 346]);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(dataCodewords)).toEqual([16, 28, 44, 64, 86, 108, 124, 154, 182, 216]);
  });

  it('round-trips through an independent decoder at every version 1–10', () => {
    // lengths chosen to land in each version (byte mode, level M)
    for (const [len, size] of [[10, 21], [20, 25], [40, 29], [60, 33], [80, 37], [100, 41], [120, 45], [150, 49], [175, 53], [210, 57]] as const) {
      const text = 'https://app.kokohub.my/#/sahkan/'.concat('a1b2c3d4e5f6'.repeat(20)).slice(0, len);
      const m = encodeQr(text);
      expect(m.length, `len ${len}`).toBe(size);
      expect(decode(m), `len ${len}`).toBe(text);
    }
  });

  it('encodes a realistic verification URL and UTF-8 text', () => {
    const url = 'https://app.kokohub.my/#/sahkan/3f2b9c0d1e4a4b6c8d7e9f0a1b2c3d4e';
    const m = encodeQr(url);
    expect(m.length).toBe(37); // 64 bytes → version 5
    expect(decode(m)).toBe(url);
    expect(decode(encodeQr('Sijil · Johan — Catur'))).toBe('Sijil · Johan — Catur');
  });

  it('rejects text beyond version 10 and renders an SVG path with quiet zone', () => {
    expect(() => encodeQr('x'.repeat(214))).toThrow(/terlalu panjang/);
    const { d, size } = qrSvgPath(encodeQr('KokoHub'));
    expect(size).toBe(21 + 8);
    expect(d.startsWith('M4 4h1v1h-1z')).toBe(true); // top-left finder corner
  });
});
