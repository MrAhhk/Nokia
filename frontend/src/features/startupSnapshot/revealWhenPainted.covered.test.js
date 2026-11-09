jest.mock('@/lib/launcherApps', () => ({ isNativeLauncher: () => true, updateStartupSnapshot: jest.fn(() => Promise.resolve('revealed')) }));
jest.mock('./useStartupSnapshot', () => ({ captureCovered: jest.fn(() => Promise.resolve(true)) }));

const flush = () => new Promise(resolve => setTimeout(resolve, 120));

beforeEach(() => {
  global.PerformanceObserver = class { observe() {} disconnect() {} };
  global.requestAnimationFrame = cb => setTimeout(cb, 0);
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: Promise.resolve() } });
  performance.getEntriesByName = jest.fn(name => (name === 'first-contentful-paint' ? [{}] : []));
});

test('a stale picture is recaptured under the cover before reveal', async () => {
  const { captureCovered } = require('./useStartupSnapshot');
  const { updateStartupSnapshot } = require('@/lib/launcherApps');
  require('./revealWhenPainted').default();
  await flush();
  expect(captureCovered).toHaveBeenCalledTimes(1);
  expect(updateStartupSnapshot).toHaveBeenLastCalledWith({ mode: 'reveal' });
  expect(captureCovered.mock.invocationCallOrder[0]).toBeLessThan(updateStartupSnapshot.mock.invocationCallOrder.at(-1));
});
