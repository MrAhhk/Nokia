jest.mock('@/lib/launcherApps', () => ({ isNativeLauncher: () => true, updateStartupSnapshot: jest.fn(() => Promise.resolve('revealed')) }));

let observers, updateStartupSnapshot;
beforeEach(() => {
  jest.resetModules();
  observers = [];
  global.PerformanceObserver = class { constructor(cb) { this.cb = cb; observers.push(this); } observe() {} disconnect() { this.off = true; } };
  global.requestAnimationFrame = cb => setTimeout(cb, 0);
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: Promise.resolve() } });
});

const flush = () => new Promise(resolve => setTimeout(resolve, 120));
const paintEntries = names => ({ getEntriesByName: name => (names.includes(name) ? [{}] : []) });

test('reveals only after the first contentful paint, then once', async () => {
  performance.getEntriesByName = jest.fn(() => []);
  ({ updateStartupSnapshot } = require('@/lib/launcherApps'));
  const reveal = require('./revealWhenPainted').default;
  reveal(); reveal();
  await flush();
  expect(updateStartupSnapshot).not.toHaveBeenCalled();
  observers[0].cb(paintEntries(['first-paint']));
  await flush();
  expect(updateStartupSnapshot).not.toHaveBeenCalled();
  observers[0].cb(paintEntries(['first-contentful-paint']));
  await flush();
  expect(updateStartupSnapshot).toHaveBeenCalledTimes(1);
  expect(updateStartupSnapshot).toHaveBeenCalledWith({ mode: 'reveal' });
});

test('an already recorded contentful paint reveals without waiting for an observer', async () => {
  performance.getEntriesByName = jest.fn(name => (name === 'first-contentful-paint' ? [{}] : []));
  ({ updateStartupSnapshot } = require('@/lib/launcherApps'));
  require('./revealWhenPainted').default();
  await flush();
  expect(updateStartupSnapshot).toHaveBeenCalledWith({ mode: 'reveal' });
});

test('the Home screen being in the page reveals without waiting for the paint event (keys answer as soon as Home exists)', async () => {
  performance.getEntriesByName = jest.fn(() => []);
  ({ updateStartupSnapshot } = require('@/lib/launcherApps'));
  require('./revealWhenPainted').default();
  await flush();
  expect(updateStartupSnapshot).not.toHaveBeenCalled();
  const root = document.createElement('div'); root.className = 'nokia-launcher';
  const lcd = document.createElement('section'); lcd.className = 'lcd-screen lcd-home'; root.appendChild(lcd);
  document.body.appendChild(root);
  await flush();
  expect(updateStartupSnapshot).toHaveBeenCalledWith({ mode: 'reveal' });
  root.remove();
});

test('waits for non-default theme readiness before revealing, then reveals once ready', async () => {
  performance.getEntriesByName = jest.fn(name => (name === 'first-contentful-paint' ? [{}] : []));
  const root = document.createElement('div');
  root.className = 'nokia-launcher';
  root.setAttribute('data-theme-ready', 'false');
  const lcd = document.createElement('section'); lcd.className = 'lcd-screen lcd-home'; root.appendChild(lcd);
  document.body.appendChild(root);

  ({ updateStartupSnapshot } = require('@/lib/launcherApps'));
  require('./revealWhenPainted').default();
  await flush();
  expect(updateStartupSnapshot).not.toHaveBeenCalled();

  root.setAttribute('data-theme-ready', 'true');
  await flush();
  expect(updateStartupSnapshot).toHaveBeenCalledWith({ mode: 'reveal' });
  root.remove();
});

test('reveals by the 300ms backstop even if theme readiness never finishes', async () => {
  performance.getEntriesByName = jest.fn(name => (name === 'first-contentful-paint' ? [{}] : []));
  const root = document.createElement('div');
  root.className = 'nokia-launcher';
  root.setAttribute('data-theme-ready', 'false');
  const lcd = document.createElement('section'); lcd.className = 'lcd-screen lcd-home'; root.appendChild(lcd);
  document.body.appendChild(root);

  ({ updateStartupSnapshot } = require('@/lib/launcherApps'));
  require('./revealWhenPainted').default();
  await flush();
  expect(updateStartupSnapshot).not.toHaveBeenCalled();

  await new Promise(resolve => setTimeout(resolve, 260));
  expect(updateStartupSnapshot).toHaveBeenCalledWith({ mode: 'reveal' });
  root.remove();
});
