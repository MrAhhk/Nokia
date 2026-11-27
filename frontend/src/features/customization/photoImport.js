import { chooseForeground, cropRect } from './themeState';
const MAX_BYTES = 12 * 1024 * 1024;
const MAX_PIXELS = 24 * 1000 * 1000;
// Headers are inspected before the browser is allowed to allocate a decoded bitmap.
export function imageDimensions(bytes) {
  const b = bytes, v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length >= 24 && b[0] === 137 && String.fromCharCode(...b.slice(1, 4)) === 'PNG' && b[4] === 13 && b[5] === 10) return { width: v.getUint32(16), height: v.getUint32(20) };
  if (b.length >= 30 && String.fromCharCode(...b.slice(0,4)) === 'RIFF' && String.fromCharCode(...b.slice(8,12)) === 'WEBP') {
    const kind = String.fromCharCode(...b.slice(12,16));
    if (kind === 'VP8X') return { width: 1 + b[24] + (b[25] << 8) + (b[26] << 16), height: 1 + b[27] + (b[28] << 8) + (b[29] << 16) };
    if (kind === 'VP8 ' && b[23] === 0x9d && b[24] === 1 && b[25] === 0x2a) return { width: v.getUint16(26,true) & 0x3fff, height: v.getUint16(28,true) & 0x3fff };
    if (kind === 'VP8L' && b[20] === 0x2f) return { width: 1 + b[21] + ((b[22] & 0x3f) << 8), height: 1 + (b[22] >> 6) + (b[23] << 2) + ((b[24] & 15) << 10) };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let p = 2;
    while (p + 4 < b.length) {
      if (b[p++] !== 0xff) break;
      while (b[p] === 0xff) p++;
      const tag = b[p++]; if (tag === 0xd9 || tag === 0xda) break;
      if (tag === 1 || (tag >= 0xd0 && tag <= 0xd7)) continue;
      if (p + 2 > b.length) break;
      const length = v.getUint16(p);
      if (length < 2 || p + length > b.length) break;
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(tag) && length >= 7) return { width: v.getUint16(p+5), height: v.getUint16(p+3) };
      p += length;
    }
  }
  throw Error('Choose a JPEG, PNG or WebP photo.');
}
export function validatePhotoSource(bytes, size) {
  if (size > MAX_BYTES) throw Error('This photo is too large. Choose one under 12 MB.');
  const dimensions = imageDimensions(bytes);
  if (!(dimensions.width > 0 && dimensions.height > 0) || dimensions.width * dimensions.height > MAX_PIXELS) throw Error('This photo is too large. Choose one under 24 megapixels.');
  return dimensions;
}
export function loadPhoto(src) {
  return new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(Error('This photo could not be opened.')); img.src = src; });
}
export async function importPhotoFile(file) {
  if (!file || file.size > MAX_BYTES) throw Error('This photo is too large. Choose one under 12 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer()); validatePhotoSource(bytes, file.size);
  const url = URL.createObjectURL(file);
  try {
    const image = await loadPhoto(url);
    // Normalize once; later crop previews never decode a full camera photograph.
    const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas'); canvas.width = Math.round(image.naturalWidth * scale); canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', .82);
  } finally { URL.revokeObjectURL(url); }
}
export function renderPhotoCrop(image, { ratio, zoom = 1, x = 50, y = 50 }) {
  const rect = cropRect(image.naturalWidth, image.naturalHeight, ratio, zoom, x, y);
  const scale = Math.min(1, 1024 / Math.max(rect.width, rect.height));
  const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(rect.width * scale)); canvas.height = Math.max(1, Math.round(rect.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, canvas.width, canvas.height);
  const sample = document.createElement('canvas'); sample.width = 16; sample.height = 16;
  const sc = sample.getContext('2d', { willReadFrequently: true }); sc.drawImage(canvas, 0, 0, 16, 16);
  const pixels = sc.getImageData(0,0,16,16).data, mean = [0,0,0];
  for (let i = 0; i < pixels.length; i += 4) { mean[0] += pixels[i]; mean[1] += pixels[i+1]; mean[2] += pixels[i+2]; }
  let dataUrl = canvas.toDataURL('image/jpeg', .84);
  if (dataUrl.length > 540000) dataUrl = canvas.toDataURL('image/jpeg', .60);
  if (dataUrl.length > 540000) throw Error('The cropped photo is too detailed to save. Try another crop.');
  return { dataUrl, foreground: chooseForeground(mean.map(n => n / 256)) };
}
