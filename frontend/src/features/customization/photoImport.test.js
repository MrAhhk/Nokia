import { imageDimensions, validatePhotoSource } from './photoImport';

test('PNG dimensions are read before decoding; oversized pixel allocation is rejected', () => {
  const bytes = new Uint8Array(24); bytes.set([137,80,78,71,13,10,26,10]);
  const view = new DataView(bytes.buffer); view.setUint32(16, 10000); view.setUint32(20, 10000);
  expect(imageDimensions(bytes)).toEqual({ width: 10000, height: 10000 });
  expect(() => validatePhotoSource(bytes, 1024)).toThrow(/large/);
});
test('empty, unsupported and over-budget files are rejected without image decode', () => {
  expect(() => validatePhotoSource(new Uint8Array(), 0)).toThrow();
  expect(() => validatePhotoSource(new Uint8Array([60,115,118,103]), 100)).toThrow();
  expect(() => validatePhotoSource(new Uint8Array(), 13 * 1024 * 1024)).toThrow(/large/);
});
