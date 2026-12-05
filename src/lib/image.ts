// Client-side image preparation: centre-crop to 4:3 landscape and downscale,
// so uploads are small (~150–300 KB) even from 12 MP phone cameras on mobile data.

export interface PrepareOptions {
  aspect?: number; // width / height, default 4/3; 0 = keep original
  maxWidth?: number;
  quality?: number;
}

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
const MAX_INPUT_BYTES = 25 * 1024 * 1024;

export async function prepareImage(file: File, opts: PrepareOptions = {}): Promise<Blob> {
  const { aspect = 4 / 3, maxWidth = 1280, quality = 0.82 } = opts;
  if (!ACCEPTED.includes(file.type) && !file.type.startsWith('image/')) {
    throw new Error('Format gambar tidak disokong. Gunakan JPG atau PNG.');
  }
  if (file.size > MAX_INPUT_BYTES) throw new Error('Gambar terlalu besar (maksimum 25MB).');

  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error('Gambar tidak dapat dibaca. Cuba simpan semula sebagai JPG.');
  });

  let sx = 0;
  let sy = 0;
  let sw = bitmap.width;
  let sh = bitmap.height;
  if (aspect > 0) {
    if (sw / sh > aspect) { const w = sh * aspect; sx = (sw - w) / 2; sw = w; }
    else { const h = sw / aspect; sy = (sh - h) / 2; sh = h; }
  }
  const scale = Math.min(1, maxWidth / sw);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Pelayar tidak menyokong pemprosesan gambar.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Gagal memproses gambar.'))), 'image/jpeg', quality),
  );
}
