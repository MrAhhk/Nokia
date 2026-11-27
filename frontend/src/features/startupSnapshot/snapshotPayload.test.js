import { buildCapturePayload, lcdContentKey, liveText, opaqueColor, resolveFont, skinSignature } from './snapshotPayload';

const base = { appearance: 'nokia', font: 'vt323', keyboardColor: 'black', nativeDisplay: 'true', cornerStyle: '', wordmark: 'NOKIA', width: 360, height: 800, dpr: 3 };
test('wallpaper revisions and icon styles invalidate the native plate identity', () => {
  const original = skinSignature(base);
  expect(skinSignature({...base,themeRevision:'new-crop'})).not.toBe(original);
  expect(skinSignature({...base,iconSet:'s60'})).not.toBe(original);
  expect(skinSignature({...base,iconColor:'original'})).not.toBe(original);
});
const VT = { family: 'VT323', path: '/static/media/VT323-Regular.1d510e1cfdc4e09bf2b2.ttf', sizeAdjust: '133%' };
const INTER = { family: 'Inter', path: '/static/media/inter-latin-600-normal.69a8d1d4.woff2', sizeAdjust: '' };
const time = { kind: 'time', familyList: 'VT323, "Courier New", monospace', faces: [VT, INTER], fontSize: '20.52px', fontWeight: '400', letterSpacing: 'normal', color: 'rgb(124, 126, 18)', align: 'center', box: { left: 230, top: 252, width: 30, height: 25 } };
const date = { ...time, kind: 'date', fontSize: '25.92px', color: 'rgb(3, 4, 0)', box: { left: 120, top: 168, width: 100, height: 26 } };

test('the skin signature is stable, readable and changes with every visible skin input', () => {
  const sig = skinSignature(base);
  expect(sig).toBe(skinSignature({ ...base }));
  expect(sig).toMatch(/^[A-Za-z0-9:._|-]{1,120}$/);
  for (const [key, value] of Object.entries({ appearance: 'sidephone', font: 'classic', keyboardColor: 'red', nativeDisplay: '', cornerStyle: '--r: 4px', wordmark: 'Mine', width: 361, height: 801, dpr: 2.75 })) {
    expect(skinSignature({ ...base, [key]: value })).not.toBe(sig);
  }
});

test('only opaque rgb colours are accepted', () => {
  expect(opaqueColor('rgb(124, 126, 18)')).toBe(0x7c7e12);
  expect(opaqueColor('rgba(1, 2, 3, 0.5)')).toBeNull();
  expect(opaqueColor('transparent')).toBeNull();
});

test('fonts resolve to the bundled TTF with its size-adjust, to system monospace, or to nothing', () => {
  expect(resolveFont('VT323, "Courier New", monospace', [VT])).toEqual({ font: VT.path, sizeAdjust: 1.33 });
  expect(resolveFont('Consolas, "Roboto Mono", "Courier New", monospace', [VT, INTER])).toEqual({ font: 'monospace', sizeAdjust: 1 });
  expect(resolveFont('Inter, sans-serif', [INTER])).toBeNull(); // woff-only face cannot be drawn natively
  expect(resolveFont('Georgia, serif', [VT])).toBeNull();
});

test('a live text keeps its exact anchor, line box and adjusted size in device pixels', () => {
  expect(liveText(time, 3)).toEqual({ kind: 'time', font: VT.path, bold: false, size: 20.52 * 1.33 * 3, color: 0x7c7e12, align: 'center', anchorX: 245 * 3, top: 252 * 3, height: 25 * 3 });
  expect(liveText({ ...time, align: 'left' }, 3).anchorX).toBe(230 * 3);
  expect(liveText({ ...time, align: 'right' }, 3).anchorX).toBe(260 * 3);
  expect(liveText({ ...time, letterSpacing: '1px' }, 3)).toBeNull();
  expect(liveText({ ...time, color: 'transparent' }, 3)).toBeNull();
  expect(liveText({ ...time, fontWeight: '700' }, 3).bold).toBe(true);
});

test('the request carries the time, date and battery track; anything unreproducible captures nothing', () => {
  const battery = { track: { left: 300, top: 12, width: 19, height: 7 }, color: 'rgb(3, 4, 0)', minPercent: 4 };
  const payload = buildCapturePayload({ skin: 'nokia.black|abc', texts: [time, date], battery, dpr: 3 });
  expect(payload.mode).toBe('capture');
  expect(payload.texts.map(t => t.kind)).toEqual(['time', 'date']);
  expect(payload.battery).toEqual({ x: 900, y: 36, width: 57, height: 21, color: 0x030400, minPercent: 4 });
  expect(buildCapturePayload({ skin: 'nokia.black|abc', texts: [date], battery, dpr: 3 })).toBeNull(); // no time
  expect(buildCapturePayload({ skin: 'nokia.black|abc', texts: [time, { ...date, familyList: 'Inter' , faces: [INTER] }], battery, dpr: 3 })).toBeNull();
  expect(buildCapturePayload({ skin: 'bad skin', texts: [time], battery: null, dpr: 3 })).toBeNull();
  expect(buildCapturePayload({ skin: 'nokia.black|abc', texts: [time], battery: { ...battery, color: 'transparent' }, dpr: 3 })).toBeNull();
  expect(buildCapturePayload({ skin: 'nokia.black|abc', texts: [time], battery: null, dpr: 3 }).battery).toBeNull();
});

test('the LCD content key is stable and changes with any content change', () => {
  const a = lcdContentKey('T-Mobile|Go to|Menu|Settings|Phone,Messages,Maps');
  expect(a).toBe(lcdContentKey('T-Mobile|Go to|Menu|Settings|Phone,Messages,Maps'));
  expect(lcdContentKey('Viettel|Go to|Menu|Settings|Phone,Messages,Maps')).not.toBe(a);
  expect(lcdContentKey('T-Mobile|Go to|Menu|Settings|Phone,Camera,Maps')).not.toBe(a);
  expect(lcdContentKey('')).toMatch(/^[a-z0-9]+$/);
});

test('the signature includes the LCD content', () => {
  const sig = skinSignature({ ...base, lcdContent: 'k1' });
  expect(skinSignature({ ...base, lcdContent: 'k2' })).not.toBe(sig);
});

test('the signature includes the device corner radii', () => {
  const sig = skinSignature({ ...base, corners: '40,40,40,40' });
  expect(skinSignature({ ...base, corners: '40,40,40,20' })).not.toBe(sig);
  expect(skinSignature({ ...base, corners: '' })).not.toBe(sig);
});
