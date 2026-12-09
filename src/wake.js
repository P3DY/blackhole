// Keeps the screen awake while you play. Steering by tilt (pointer.js) never touches the screen, so without this a
// phone dims and locks mid-run. `hold(wanted)` is called every frame: the lock is taken while it's wanted and the
// page is showing, and let go otherwise. The browser drops it whenever the page is hidden, so it's taken again on
// the first frame after you come back. Where there's no Screen Wake Lock API, or the browser refuses it, nothing
// happens (a refusal is retried after RETRY seconds).
const RETRY = 10;

export function createWakeLock() {
  const api = navigator.wakeLock;
  let lock = null; // the WakeLockSentinel while held
  let asking = false; // a request is on its way
  let refusedAt = -Infinity; // performance.now() of the last refusal
  let wanted = false;

  function take() {
    asking = true;
    api.request('screen').then(
      (sentinel) => {
        asking = false;
        lock = sentinel;
        sentinel.addEventListener('release', () => lock === sentinel && (lock = null));
        if (!wanted || document.hidden) release(); // let go already, while it was on its way
      },
      () => {
        asking = false;
        refusedAt = performance.now();
      },
    );
  }

  function release() {
    const held = lock;
    lock = null;
    held?.release().catch(() => {});
  }

  return {
    hold(value) {
      if (!api) return;
      wanted = value;
      const showing = wanted && !document.hidden;
      if (showing && !lock && !asking && performance.now() - refusedAt > RETRY * 1000) take();
      else if (!showing && lock) release();
    },

    // Whether the lock is held right now.
    get held() {
      return lock !== null;
    },

    dispose() {
      wanted = false;
      release();
    },
  };
}
