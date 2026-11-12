/* Capacitor 6.2.1 leaves bridge null when Android cannot create a WebView.
 * Keep the upstream Android lifecycle calls, and guard only bridge callbacks.
 * Applied on install and before production builds; no dependency upgrade.
 */
const fs = require('node:fs');
const path = require('node:path');

const guardedCalls = [
  'bridge.saveInstanceState(outState);',
  'this.bridge.onRestart();',
  'this.bridge.onDetachedFromWindow();',
];

function patchBridgeActivity(source, version) {
  if (version !== '6.2.1') {
    throw new Error(`Review the WebView lifecycle patch for Capacitor Android ${version}; expected 6.2.1.`);
  }
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  let patched = source;
  for (const call of guardedCalls) {
    const before = `        ${call}`;
    const after = [
      '        if (bridge != null) {',
      `            ${call}`,
      '        }',
    ].join(newline);
    if (patched.includes(after)) continue;
    // Fail before writing if upstream changes: never silently ship an unpatched build.
    if (patched.split(before).length !== 2) {
      throw new Error(`Capacitor lifecycle source changed near ${call}; review the patch.`);
    }
    patched = patched.replace(before, after);
  }
  return patched;
}

// MainActivity may create its bridge after a native first frame. Android's Activity
// registry requires a not-yet-STARTED LifecycleOwner, so the host supplies that owner
// while preserving the default behavior of every other Capacitor Activity/Fragment.
function patchDeferredResults(activity, bridge, version) {
  if (version !== '6.2.1') throw new Error(`Review deferred result registration for Capacitor Android ${version}.`);
  const nl = activity.includes('\r\n') ? '\r\n' : '\n';
  const anchor = '    public Bridge getBridge() {';
  if (!activity.includes('registerForBridgeActivityResult(')) {
    if (activity.split(anchor).length !== 2) throw new Error('Capacitor Activity result source changed.');
    const method = [
      '    public <I, O> androidx.activity.result.ActivityResultLauncher<I> registerForBridgeActivityResult(',
      '        androidx.activity.result.contract.ActivityResultContract<I, O> contract,',
      '        androidx.activity.result.ActivityResultCallback<O> callback',
      '    ) {',
      '        return registerForActivityResult(contract, callback);',
      '    }', '', anchor,
    ].join(nl);
    activity = activity.replace(anchor, method);
  }
  if (!bridge.includes('((BridgeActivity) context).registerForBridgeActivityResult(contract, callback)')) {
    const before = '            return context.registerForActivityResult(contract, callback);';
    if (bridge.split(before).length !== 2) throw new Error('Capacitor Bridge result source changed.');
    const bnl = bridge.includes('\r\n') ? '\r\n' : '\n';
    bridge = bridge.replace(before, [
      '            if (context instanceof BridgeActivity) {',
      '                return ((BridgeActivity) context).registerForBridgeActivityResult(contract, callback);',
      '            }', before,
    ].join(bnl));
  }
  return { activity, bridge };
}

function applyPatch() {
  const packageRoot = path.resolve(__dirname, '../node_modules/@capacitor/android');
  const { version } = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  const file = path.join(packageRoot, 'capacitor/src/main/java/com/getcapacitor/BridgeActivity.java');
  const source = fs.readFileSync(file, 'utf8');
  const bridgeFile = path.join(packageRoot, 'capacitor/src/main/java/com/getcapacitor/Bridge.java');
  const bridgeSource = fs.readFileSync(bridgeFile, 'utf8');
  // Validate both sources before writing either one.
  const patched = patchDeferredResults(patchBridgeActivity(source, version), bridgeSource, version);
  if (source !== patched.activity) fs.writeFileSync(file, patched.activity);
  if (bridgeSource !== patched.bridge) fs.writeFileSync(bridgeFile, patched.bridge);
  console.log(`Capacitor Android ${version}: WebView fallback lifecycle guards verified.`);
}

if (require.main === module) applyPatch();
module.exports = { patchBridgeActivity, patchDeferredResults };
