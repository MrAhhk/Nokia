import fs from 'fs';
import path from 'path';

test('phone Home artwork fits its decoded cache budget while retaining large-display artwork', () => {
  const image = name => {
    const png = fs.readFileSync(path.join(__dirname, 'assets/hardware', name));
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
  };
  const phoneImages = ['dpad-steel-sharp-512.png', 'keyboard-fabric-768.png',
    'generated-black-glass-phone.png', 'dpad-inner-wall-phone.png', 'dpad-outer-wall-shading-phone.png'].map(image);
  // Chromium can retain these as RGBA even when the encoded texture is RGB.
  expect(phoneImages.reduce((bytes, img) => bytes + img.width * img.height * 4, 0))
    .toBeLessThanOrEqual(6 * 1024 * 1024);
  expect(image('dpad-steel-sharp-1536.png').width).toBeGreaterThanOrEqual(1536);
  const hardware = fs.readFileSync(path.join(__dirname, 'components/ReferenceHardware.css'), 'utf8');
  const colors = fs.readFileSync(path.join(__dirname, 'features/customization/keyboardColors.css'), 'utf8');
  expect(hardware).toContain('dpad-steel-sharp-512.png');
  expect(hardware).not.toContain("url('../assets/hardware/dpad-steel-sharp.webp')");
  expect(colors).toContain('keyboard-fabric-768.png');
});
