import fs from 'fs';
import path from 'path';

const native = name => fs.readFileSync(path.resolve(__dirname, '../../../android/app/src/main/java/com/nokialauncher', name), 'utf8');

test('settings requests always disclose again, even with saved service consent', () => {
  const gate = native('AccessibilityConsent.java');
  const request = gate.slice(gate.indexOf('void request('));
  expect(request).not.toContain('hasConsent(');
  expect(request).toContain('"needsDisclosure", true');
});

test('only explicit acknowledgement reaches the single accessibility settings opener', () => {
  const plugin = native('LauncherAppsPlugin.java');
  expect(plugin.match(/new Intent\(Settings.ACTION_ACCESSIBILITY_SETTINGS\)/g)).toHaveLength(1);
  expect(plugin.match(/openConsentedAccessibilitySettings\(call\)/g)).toHaveLength(1);
  const acknowledged = plugin.slice(plugin.indexOf('public void showAccessibilitySettings'), plugin.indexOf('private void openConsentedAccessibilitySettings'));
  expect(acknowledged).toContain('acceptedDisclosureVersion');
  expect(acknowledged).toContain('AccessibilityConsent.accept(getContext())');
});
