import * as THREE from 'three';
import { HAPTICS, STORAGE } from './config.js';
import { reducedMotion, readFlag, touchScreen, watchReducedMotion, writeFlag } from './settings.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const OFF_STORAGE = `${STORAGE}:haptics-off`;

// How the danger pulse beats at `threat` (0–1, as the danger growl's): { length } in milliseconds every `every`
// seconds, or null below HAPTICS.pulse.least.
export function pulseOf(threat) {
  const { least, length, every } = HAPTICS.pulse;
  if (!(threat >= least)) return null;
  const t = clamp(threat, 0, 1);
  return { length: Math.round(lerp(length[0], length[1], t)), every: lerp(every[0], every[1], t) };
}

// The threat the danger growl and the vignette follow, from the HUD's `danger`.
export const threatOf = (danger) => smoothstep(danger, 0.2, 1);

// Phone haptics: the world talking through your hand, not the HUD. A buzz when you swallow a core or a rival, a
// tick as a nearby ring changes sides, and a pulse that beats with the danger growl near a heavier hole. Only on
// touch screens whose browser can vibrate (not iOS), and quiet under reduced motion. A switch in the Touch tab
// (`page`, from pointer.js) turns it off. A browser only vibrates once the page has been touched, so until then
// nothing is asked of it (Chrome warns in the console about each call that comes too early).
export function createHaptics({ settings, page }) {
  const canVibrate = typeof navigator.vibrate === 'function';
  const touch = touchScreen();
  let off = readFlag(OFF_STORAGE);
  let busyUntil = 0; // performance.now() until which a buzz is playing, which a pulse mustn't cut short
  let beat = 0; // seconds until the next pulse
  let buzzing = false; // whether a pulse or buzz may still be going, so it can be stopped

  const group = settings.addGroup(page, 'Feel');
  const input = settings.addSwitch(group, 'Vibration', '', (on) => {
    off = !on;
    writeFlag(OFF_STORAGE, off);
    if (off) stop();
  });
  const row = input.closest('label');

  function draw() {
    input.checked = !off && canVibrate;
    input.disabled = !canVibrate;
    row.classList.toggle('dim', !canVibrate || reducedMotion());
    row.title = !canVibrate
      ? "This browser can't vibrate"
      : reducedMotion()
        ? 'Quiet while your device asks for reduced motion'
        : 'A buzz when you swallow something, a tick when a ring changes sides, a pulse near danger';
  }
  draw();
  const unwatch = watchReducedMotion(draw);

  const allowed = () =>
    canVibrate && touch && !off && !reducedMotion() && !document.hidden && (navigator.userActivation?.hasBeenActive ?? true);

  function vibrate(pattern) {
    if (!allowed()) return false;
    buzzing = navigator.vibrate(pattern) || buzzing;
    return true;
  }

  function stop() {
    if (!buzzing) return;
    buzzing = false;
    if (canVibrate) navigator.vibrate(0);
  }

  return {
    // You swallowed a black hole; `share` is its mass as a share of yours, after the meal.
    swallow(share) {
      const size = clamp(Math.sqrt(2 * share), 0.4, 1);
      const pattern = HAPTICS.swallow.map((ms, i) => (i % 2 === 0 ? Math.round(ms * size) : ms));
      if (vibrate(pattern)) busyUntil = performance.now() + pattern.reduce((a, b) => a + b, 0);
    },

    // A black hole near you changed sides: one tick if you now outweigh it, two if it now outweighs you.
    sideChange(prey) {
      if (performance.now() < busyUntil) return;
      const { tick } = HAPTICS;
      if (vibrate(prey ? [tick] : [tick, 70, tick])) busyUntil = performance.now() + (prey ? tick : 2 * tick + 70);
    },

    // Every frame, with the game's delta (0 while paused) and the HUD's `danger` (0 once you're gone).
    update(delta, danger) {
      const pulse = delta > 0 ? pulseOf(threatOf(danger)) : null;
      if (!pulse) {
        beat = 0;
        if (delta === 0 && performance.now() >= busyUntil) stop(); // paused: nothing goes on buzzing
        return;
      }
      beat -= delta;
      if (beat > 0) return;
      beat = pulse.every;
      if (performance.now() >= busyUntil) vibrate(pulse.length);
    },

    dispose() {
      unwatch();
      stop();
    },
  };
}
