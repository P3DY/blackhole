import { FRAME_CAP, QUALITY, STORAGE } from './config.js';
import { FIRST_LOOK, createPacer, stepsDown } from './pacer.js';
import { readChoice, readFlag, writeChoice, writeFlag } from './settings.js';

// The presets, best first, as [key, label, title]. What each one sets is QUALITY in config.js.
const PRESETS = [
  ['high', 'High', 'Every star, the full bloom, and lensing around every black hole in view'],
  ['medium', 'Medium', 'Seven stars in ten, brightened to make up for the rest, Balanced resolution, fewer lenses'],
  ['low', 'Low', 'Under half the stars, brightened to make up for the rest, a lighter bloom, Fast resolution, the biggest lenses only'],
];
const PRESET_KEYS = PRESETS.map(([key]) => key);
// How sharp the picture is, as [key, label, title, the most screen pixels per CSS pixel]. Fill rate is what limits
// the game on a phone (additive points, the lens pass and bloom, all into half-float buffers), and the pixel
// ratio is the biggest lever on it: 1.5 instead of 2 draws 44% fewer pixels.
const RESOLUTIONS = [
  ['sharp', 'Sharp', 'Up to two pixels per point on high-density screens', 2],
  ['balanced', 'Balanced', 'Up to one and a half: much lighter on the graphics chip', 1.5],
  ['fast', 'Fast', 'One pixel per point: the lightest, a little soft on high-density screens', 1],
];
const RESOLUTION_KEYS = RESOLUTIONS.map(([key]) => key);
const PRESET_STORAGE = `${STORAGE}:quality`; // the preset you picked
const FIRST_STORAGE = `${STORAGE}:quality-first`; // the one the first launch picked, kept until you pick one
const CAP_STORAGE = `${STORAGE}:cap`;
const RESOLUTION_STORAGE = `${STORAGE}:resolution`;
const BLOOM_STORAGE = `${STORAGE}:no-bloom`;
const ADAPT_STORAGE = `${STORAGE}:no-adapt`;
// The pixel ratio never drops below this, however slow it gets.
const LEAST_RATIO = 0.6;

// The Video tab of the settings menu: a preset (High, Medium or Low), a 30 fps cap, the resolution, whether it
// adapts to the frame rate, the bloom, and full screen where the browser allows it. A preset sets how many stars
// are drawn, the bloom's size, how many lenses are drawn and the resolution (QUALITY in config.js), and the
// resolution can then be changed on its own. Until you pick a preset, the first launch picks one: High (Medium on
// touch screens), stepped down if its first few seconds run slow (stepsDown() in pacer.js), and kept from then
// on. While adapting (the default), the resolution chosen is the most it goes up to, and it's scaled down while
// frames are slow (see pacer.js). Call update() every frame drawn.
//
// It sets `renderer`'s pixel ratio itself, and again whenever the screen's density changes (a window moved to
// another monitor, or the page zoomed). The game picks up a new ratio or size on its next frame. `onBloom(on)` is
// called at once and whenever the bloom is switched, and `onPreset(QUALITY[key])` at once and whenever the
// preset changes. `frameTime` is the least time the host should leave between frames (0 for no cap).
export function createGraphics({ renderer, settings, onBloom, onPreset }) {
  const touch = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const picked = readChoice(PRESET_STORAGE, [...PRESET_KEYS, null], null);
  const first = readChoice(FIRST_STORAGE, [...PRESET_KEYS, null], null);
  let preset = picked ?? first ?? (touch ? 'medium' : 'high');
  // The frame times of the first launch's first look, while it's taking one. Null once there's nothing to pick.
  let look = (picked ?? first) === null ? [] : null;
  let lookStart = null;
  let lastFrame = null;
  const ownResolution = readChoice(RESOLUTION_STORAGE, [...RESOLUTION_KEYS, null], null) !== null;
  let resolution = readChoice(RESOLUTION_STORAGE, RESOLUTION_KEYS, QUALITY[preset].resolution);
  let bloom = !readFlag(BLOOM_STORAGE);
  let adapt = !readFlag(ADAPT_STORAGE);
  let cap = readFlag(CAP_STORAGE);
  const stretch = () => (cap ? 60 / FRAME_CAP : 1); // frames capped at 30 take twice as long, and that's fine
  const pacer = createPacer();
  const seconds = () => performance.now() / 1000;
  pacer.reset(seconds(), stretch());

  function apply() {
    const [, , , most] = RESOLUTIONS.find(([key]) => key === resolution);
    const best = Math.min(window.devicePixelRatio || 1, most);
    const ratio = adapt ? Math.max(Math.min(best, LEAST_RATIO), best * pacer.scale) : best;
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
  }

  // A media query that matches only the current density, so it fires once when that changes.
  let density = null;
  function watchDensity() {
    density?.removeEventListener('change', onDensity);
    density = window.matchMedia?.(`(resolution: ${window.devicePixelRatio || 1}dppx)`) ?? null;
    density?.addEventListener('change', onDensity);
  }
  function onDensity() {
    apply();
    watchDensity();
  }

  const page = settings.addTab('Video');
  const quality = settings.addGroup(page, 'Quality');
  const presetChoices = settings.addChoices(quality, PRESETS, (key) => {
    writeChoice(PRESET_STORAGE, key);
    look = null;
    setPreset(key, true);
  });

  const capSwitch = settings.addSwitch(
    quality,
    `${FRAME_CAP} frames a second`,
    `Draw at most ${FRAME_CAP} frames a second: cooler, easier on the battery, and steadier than a 60 that sags`,
    (checked) => {
      cap = checked;
      writeFlag(CAP_STORAGE, checked);
      pacer.reset(seconds(), stretch());
      apply();
    },
  );
  capSwitch.checked = cap;

  const resolutionGroup = settings.addGroup(page, 'Resolution');
  const choices = settings.addChoices(resolutionGroup, RESOLUTIONS, (key) => {
    writeChoice(RESOLUTION_STORAGE, key);
    setResolution(key);
  });

  // A preset, with the resolution it goes with if `withResolution` (the first look leaves alone a resolution you
  // picked yourself).
  function setPreset(key, withResolution) {
    preset = key;
    for (const [other, input] of Object.entries(presetChoices)) input.checked = other === key;
    if (withResolution) setResolution(QUALITY[key].resolution);
    onPreset(QUALITY[key]);
  }

  function setResolution(key) {
    resolution = key;
    for (const [other, input] of Object.entries(choices)) input.checked = other === key;
    pacer.reset(seconds(), stretch());
    apply();
  }

  const adaptSwitch = settings.addSwitch(
    resolutionGroup,
    'Adapt to frame rate',
    'Lower the resolution while the game can’t keep up, and raise it again when it can',
    (checked) => {
      adapt = checked;
      writeFlag(ADAPT_STORAGE, !checked);
      pacer.reset(seconds(), stretch());
      apply();
    },
  );
  adaptSwitch.checked = adapt;

  const effects = settings.addGroup(page, 'Effects');
  const bloomSwitch = settings.addSwitch(effects, 'Bloom', 'The glow around bright stars and black holes', (checked) => {
    bloom = checked;
    writeFlag(BLOOM_STORAGE, !checked);
    onBloom(bloom);
  });
  bloomSwitch.checked = bloom;

  // Full screen, where it's offered (not on iPhones). On phones it also hides the browser's bars.
  let fullscreen = null;
  const onFullscreen = () => fullscreen && (fullscreen.checked = document.fullscreenElement !== null);
  if (document.fullscreenEnabled) {
    fullscreen = settings.addSwitch(effects, 'Full screen', 'Fill the whole screen', (checked) => {
      const change = checked ? document.documentElement.requestFullscreen() : document.exitFullscreen();
      change?.catch(onFullscreen);
    });
    document.addEventListener('fullscreenchange', onFullscreen);
  }

  setResolution(resolution);
  watchDensity();
  onBloom(bloom);
  setPreset(preset, false);

  // The first launch's first look: frame times from FIRST_LOOK.start seconds in, for FIRST_LOOK.length seconds,
  // then a preset from them. The resolution doesn't adapt meanwhile, so it judges the preset as it stands.
  function firstLook(now) {
    const delta = lastFrame === null ? 0 : now - lastFrame;
    lastFrame = now;
    lookStart ??= now;
    if (now - lookStart < FIRST_LOOK.start) return;
    look.push(delta);
    if (now - lookStart < FIRST_LOOK.start + FIRST_LOOK.length) return;
    const steps = stepsDown(look, stretch());
    look = null;
    const key = PRESET_KEYS[Math.min(PRESET_KEYS.length - 1, PRESET_KEYS.indexOf(preset) + steps)];
    writeChoice(FIRST_STORAGE, key);
    if (key !== preset) setPreset(key, !ownResolution);
    pacer.reset(now, stretch());
  }

  return {
    // Every frame drawn.
    update() {
      if (look) firstLook(seconds());
      else if (adapt && pacer.sample(seconds()) !== null) apply();
    },

    // The least time to leave between frames, in seconds: 0 unless they're capped.
    get frameTime() {
      return cap ? 1 / FRAME_CAP : 0;
    },

    get preset() {
      return preset;
    },

    // Picks a preset as the menu would (for the smoke test).
    pick(key) {
      presetChoices[key].click();
    },

    dispose() {
      density?.removeEventListener('change', onDensity);
      document.removeEventListener('fullscreenchange', onFullscreen);
    },
  };
}
