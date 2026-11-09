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
