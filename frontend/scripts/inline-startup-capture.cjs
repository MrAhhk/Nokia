const fs = require('node:fs');
const HtmlWebpackPlugin = require('html-webpack-plugin');

// Preserve the exact read-only pre-writer code and execution order, while
// removing one parser-blocking asset request from the cold local document.
function inlineStartupCapture(html, source) {
  const tags = html.match(/<script\b[^>]*\bsrc=["'][^"']*billing-legacy-capture\.js["'][^>]*>\s*<\/script>/gi) || [];
  if (tags.length !== 1 || /<\/script/i.test(source)) throw new Error('Cannot safely inline startup capture');
  return html.replace(tags[0], () => `<script data-startup-capture>${source}</script>`);
}
class InlineStartupCapturePlugin {
  constructor(file) { this.file = file; }
  apply(compiler) {
    compiler.hooks.compilation.tap('InlineStartupCapture', compilation => {
      HtmlWebpackPlugin.getHooks(compilation).beforeEmit.tap('InlineStartupCapture', data => {
        data.html = inlineStartupCapture(data.html, fs.readFileSync(this.file, 'utf8'));
        return data;
      });
    });
  }
}
module.exports = { InlineStartupCapturePlugin, inlineStartupCapture };
