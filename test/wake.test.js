import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWakeLock } from '../src/wake.js';

// A stand-in for the Screen Wake Lock API: `requests` counts the requests, and each sentinel can be released by the
// page or (as when the page is hidden) by the browser.
function fakeApi({ refuse = false } = {}) {
  const api = { requests: 0, sentinels: [] };
  api.request = () => {
    api.requests++;
    if (refuse) return Promise.reject(new Error('NotAllowedError'));
    const listeners = [];
    const sentinel = {
      released: false,
      addEventListener: (type, listener) => type === 'release' && listeners.push(listener),
      release() {
        if (!sentinel.released) {
          sentinel.released = true;
          for (const listener of listeners) listener();
        }
        return Promise.resolve();
      },
    };
    api.sentinels.push(sentinel);
    return Promise.resolve(sentinel);
  };
  return api;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('createWakeLock', () => {
  let page;
  beforeEach(() => {
    page = { hidden: false };
    vi.stubGlobal('document', page);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('holds the lock while wanted, and lets go when not', async () => {
    const api = fakeApi();
    vi.stubGlobal('navigator', { wakeLock: api });
    const wake = createWakeLock();
    wake.hold(true);
    wake.hold(true); // a frame while the request is on its way asks nothing more
    await settle();
    expect(api.requests).toBe(1);
    expect(wake.held).toBe(true);
    wake.hold(true);
    expect(api.requests).toBe(1);

    wake.hold(false); // paused
    expect(wake.held).toBe(false);
    expect(api.sentinels[0].released).toBe(true);
    wake.dispose();
  });

  it('takes it again after the browser drops it for a hidden page', async () => {
    const api = fakeApi();
    vi.stubGlobal('navigator', { wakeLock: api });
    const wake = createWakeLock();
    wake.hold(true);
    await settle();

    page.hidden = true;
    api.sentinels[0].release(); // the browser lets go
    wake.hold(true);
    expect(wake.held).toBe(false);
    expect(api.requests).toBe(1); // not while hidden

    page.hidden = false;
    wake.hold(true);
    await settle();
    expect(api.requests).toBe(2);
    expect(wake.held).toBe(true);
    wake.dispose();
  });

  it("lets go of a lock that arrives once it's no longer wanted", async () => {
    const api = fakeApi();
    vi.stubGlobal('navigator', { wakeLock: api });
    const wake = createWakeLock();
    wake.hold(true);
    wake.hold(false);
    await settle();
    expect(wake.held).toBe(false);
    expect(api.sentinels[0].released).toBe(true);
  });

  it('waits before asking again after a refusal, and does nothing without the API', async () => {
    const api = fakeApi({ refuse: true });
    vi.stubGlobal('navigator', { wakeLock: api });
    const wake = createWakeLock();
    wake.hold(true);
    await settle();
    for (let i = 0; i < 10; i++) wake.hold(true);
    expect(api.requests).toBe(1);
    expect(wake.held).toBe(false);

    vi.stubGlobal('navigator', {});
    const none = createWakeLock();
    expect(() => none.hold(true)).not.toThrow();
    expect(none.held).toBe(false);
  });
});
