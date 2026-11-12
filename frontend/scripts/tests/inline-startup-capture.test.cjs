const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { inlineStartupCapture } = require('../inline-startup-capture.cjs');

test('the exact existing capture executes synchronously before deferred bundle writers', () => {
  const source = fs.readFileSync(path.resolve(__dirname,'../../public/billing-legacy-capture.js'),'utf8');
  const html = '<head><script src="./billing-legacy-capture.js"></script><script defer src="main.js"></script></head>';
  const output = inlineStartupCapture(html, source);
  assert(output.includes(`<script data-startup-capture>${source}</script>`));
  assert(output.indexOf(source) < output.indexOf('<script defer'));
  assert(!output.includes('src="./billing-legacy-capture.js"'));
  // Replacement tokens in JS must remain literal, not expand against the HTML.
  assert(inlineStartupCapture(html, 'const token="$&";').includes('const token="$&";'));
});
test('unexpected templates or script terminators fail the build instead of changing capture ordering',()=>{
  assert.throws(()=>inlineStartupCapture('<head></head>','source'));
  assert.throws(()=>inlineStartupCapture('<script src="./billing-legacy-capture.js"></script>','</script>'));
});
