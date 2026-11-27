const assert = require('node:assert/strict');
const { chromium } = require('C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const catalog = require('../src/features/customization/themeCatalog.json');

const origin = process.env.THEME_PREVIEW_ORIGIN || 'http://127.0.0.1:4212';
const first = catalog.find(item => item.group === 'nokia');
const next = catalog.find(item => item.group === 'nokia' && item.foreground !== first.foreground);

async function verify() {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  let releaseRequest;
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(() => {
      localStorage.setItem('nokia-launcher.onboarding', JSON.stringify({ completed: true }));
      localStorage.setItem('nokia-launcher-system-tone-setup.v1', 'skipped');
    });
    let reportRequest;
    const requestStarted = new Promise(resolve => { reportRequest = resolve; });
    const hold = new Promise(resolve => { releaseRequest = resolve; });
    await page.route(new URL(next.src, origin).href, async route => {
      reportRequest();
      await hold;
      await route.continue();
    });

    await page.goto(origin);
    await page.getByRole('button', { name: 'Settings or Back', exact: true }).click();
    await page.getByTestId('settings-item-customization').click();
    await page.getByTestId('open-miniscreen-theme').click();
    await page.locator('[data-theme-group="nokia"]').click();
    const picker = page.getByTestId('screen-miniscreen-theme');

    const waitForWallpaper = id => page.waitForFunction(wallpaperId => {
      const frame = document.querySelector('.nokia-launcher');
      return frame?.dataset.miniscreenTheme === wallpaperId && frame.dataset.themeReady === 'true';
    }, id);
    const paintedStyle = () => picker.evaluate(element => {
      const style = getComputedStyle(element);
      return { background: style.backgroundImage, color: style.color };
    });

    await waitForWallpaper(first.id);
    const previous = await paintedStyle();
    assert.ok(previous.background.includes(new URL(first.src, origin).href), previous.background);
    await page.locator(`[data-wallpaper-id="${next.id}"]`).click();
    await Promise.race([requestStarted, page.waitForTimeout(5000).then(() => { throw Error('Preview image was not requested'); })]);
    assert.equal(await page.getByTestId('nokia-launcher').getAttribute('data-theme-ready'), 'false');
    const heldFrames = await picker.evaluate(async element => {
      const styles = [];
      for (let i = 0; i < 5; i += 1) {
        await new Promise(requestAnimationFrame);
        const style = getComputedStyle(element);
        styles.push({ background: style.backgroundImage, color: style.color });
      }
      return styles;
    });
    for (const style of heldFrames) assert.deepEqual(style, previous);

    releaseRequest();
    await waitForWallpaper(next.id);
    const replacement = await paintedStyle();
    assert.ok(replacement.background.includes(new URL(next.src, origin).href), replacement.background);
    assert.notEqual(replacement.color, previous.color);
    console.log(`Computed wallpaper and palette stayed stable during ${heldFrames.length} deferred preview frames and changed after the new asset loaded.`);
  } finally {
    releaseRequest?.();
    await browser.close();
  }
}

verify().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
