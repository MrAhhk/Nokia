import fs from 'fs';
import path from 'path';
const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');

test('native fill preserves automatic metal rim without a manual calibration route', () => {
  const css=read('src/components/ReferenceHardware.css');
  const frame=read('src/components/NokiaFrame.jsx');
  const menu=read('src/features/customization/CustomizationFeature.jsx');
  const activity=read('android/app/src/main/java/com/nokialauncher/MainActivity.java');
  expect(css).toContain('.nokia-launcher[data-native-display="true"][data-appearance] { border-radius: 0; }');
  expect(css).toContain('border-radius: var(--display-corner-tl, 0px)');
  expect(css).not.toContain('.nokia-shell-rim { display: none; }');
  expect(frame).not.toContain('useDisplayFit');
  expect(menu).not.toMatch(/DisplayFitFeature|open-display-fit|Screen corners/);
  expect(activity).toContain('DisplayCornerAdapter');
});

test('realistic transform feedback has a bounded release and respects reduced motion',()=>{
  const css=read('src/components/ReferenceHardware.css');
  expect(css).toContain('--hardware-feedback-duration, 240ms');
  expect(css).toContain('--hardware-feedback-duration: 85ms');
  expect(css).toContain('@media (prefers-reduced-motion: reduce)');
});
