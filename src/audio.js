import * as THREE from 'three';
import { AUDIO, DRAG, MERGER, STORAGE, THRUST, heardFrom } from './config.js';
import { readChoice, readFlag, readLevel, writeChoice, writeFlag } from './settings.js';
import { mulberry32 } from './utils.js';

const { clamp, smoothstep } = THREE.MathUtils;

// --- The score --------------------------------------------------------------------
//
// A slow progression in D minor, one chord every CHORD_TIME seconds, as [bass, pad voicing] in MIDI notes.
// It's rendered once, offline, into a buffer that loops for the rest of the game.
const CHORDS = [
  [38, [50, 57, 60, 64, 65]], // Dm9
  [34, [46, 53, 57, 60, 62]], // B♭maj9
  [31, [43, 50, 53, 58, 60]], // Gm11
  [33, [45, 52, 55, 60, 62]], // Am7 add 11
];
const CHORD_TIME = 10;
const LOOP = CHORDS.length * CHORD_TIME; // seconds
const TAIL = 14; // seconds of release, echo and reverb after the loop's end, folded back onto its start
const MUSIC_RATE = 32000; // it's dark music, so 16 kHz of bandwidth is plenty
const MUSIC_SEED = 40; // its own stream: the universe's must not be touched
const PENTATONIC = [50, 53, 55, 57, 60, 62]; // D minor pentatonic, D3–D4: a hum for each star you absorb
const REWARD = [50, 57, 62, 64, 69, 74]; // an open Dsus2, hummed upward when you swallow a black hole
const SIDE_UP = [57, 62]; // A3 up to D4: a black hole near you is now lighter than you…
const SIDE_DOWN = [57, 51]; // …or A3 down to E♭3: it now outweighs you
const OPEN = 20000; // the horizon filter's cutoff while you're alive…
const SLOWED = 900; // …and while a hint has slowed time right down

// What feeding sounds like, under the swirl: [key, label, description]. It's the player's choice: all of them
// are built, and the Feeding section of the settings menu's Sound tab picks the one you hear.
const FEEDS = [
  ['crackle', 'Crackle', 'Sparse bright clicks, like embers'],
  ['tuned', 'Tuned', 'Breathy noise tuned to D minor, like blowing across a bottle'],
  ['drone', 'Drone', 'A low chord that swells and opens up as you feed'],
  ['rain', 'Rain', 'A soft, low patter, like rain on a tent'],
  ['whoosh', 'Whoosh', 'Low noise circling you at the speed of the disk'],
  ['gulps', 'Gulps', 'Soft low swallows, quicker the harder you feed'],
];
const FEED_STORAGE = `${STORAGE}:feeding`;
const PREVIEW = 2.5; // seconds you hear a feeding sound when you pick it, as if feeding hard

// The master mute, a switch in the settings menu that M toggles too, remembered in localStorage.
const MUTE_STORAGE = `${STORAGE}:muted`;
// A slider under it for each bus, its level (0–1) remembered too. Music and Effects used to be switches, kept
// under `was`: one that was off starts its sliders at 0.
const VOLUMES = [
  { key: 'music', label: 'Music', title: 'The score', was: 'music-muted' },
  { key: 'ambience', label: 'Ambience', title: 'Wind, rumble and the growl of danger', was: 'effects-muted' },
  { key: 'effects', label: 'Effects', title: 'Feeding, chimes and swallows', was: 'effects-muted' },
];
const volumeStorage = (key) => `${STORAGE}:volume-${key}`;
// A bus's gain at a slider's level: AUDIO's gain for it at the top, and the square of the level below that, since
// that's closer to how loud it sounds. Halfway is about 12 dB down.
export const loudness = (key, level) => AUDIO[key] * level * level;
// Activation-triggering events (pointerdown only counts for a mouse, hence pointerup and touchend).
const UNLOCK_EVENTS = ['pointerdown', 'pointerup', 'touchend', 'keydown'];

const midi = (note) => 440 * 2 ** ((note - 69) / 12);

// Everything you hear, synthesised with the Web Audio API: there are no sound files. Browsers only allow sound
// after a click, tap or key press. The slow part of building it is done while the page is idle after loading, so
// the first one doesn't stall the game. `camera` pans distant sounds. It adds its switches and the feeding sounds
// to `settings` (the menu); M toggles the master mute too (game.js handles the key).
export function createAudio({ camera, settings }) {
  const levels = Object.fromEntries(
    VOLUMES.map(({ key, was }) => [key, readLevel(volumeStorage(key), readFlag(`${STORAGE}:${was}`) ? 0 : 1)]),
  );
  let feed = readChoice(FEED_STORAGE, FEEDS.map(([key]) => key), AUDIO.feeding);
  const menu = buildMenu();

  let ctx = null; // the context, once everything is built
  let parts = null; // the slow parts of building it, made ahead (see prepare())
  let unlocked = false; // whether a click, tap or key press has started the context
  let muted = readFlag(MUTE_STORAGE);
  let master, horizon, musicBus, ambience, effects, reverb, feedSend, pink, brown;
  let wind, rumble, tension, vortex, hiss;
  let feedSound = null; // the chosen feeding sound, once built: { key, out, sources, follow }
  // Rendering needs no click, so it starts now and is usually done before the first one.
  const score = typeof OfflineAudioContext === 'undefined' ? null : renderMusic();
  let music = null; // the looping source, once the score has rendered
  const shots = new Set(); // sound effects that may still be ringing: { nodes, until }, nodes to disconnect after
  const samples = new Map(); // every sound effect, rendered ahead (see EFFECTS), by name
  const targets = new WeakMap(); // the value each AudioParam is gliding toward (see glide())
  let starCredit = 0; // stars absorbed since the last chime
  let chimeWait = 0;
  let gulpWait = 0;
  let previewUntil = 0; // context time until which the chosen feeding sound plays as if you were feeding
  let sinceGlide = 0;

  const offset = new THREE.Vector3();
  const right = new THREE.Vector3();

  const running = () => ctx !== null && ctx.state === 'running' && !muted;
  // Glides `param` toward `value`. The layers are set 20 times a second, mostly to what they already are, and
  // every automation event is handed to the audio thread, so a glide toward the same value is skipped.
  const glide = (param, value, time = 0.15) => {
    const last = targets.get(param);
    if (last !== undefined && Math.abs(value - last) <= 1e-4 * Math.abs(last) + 1e-6) return;
    targets.set(param, value);
    param.setTargetAtTime(value, ctx.currentTime, time);
  };

  // The slow part of building it all: the context, the noise and the reverb, about half a second on a mid-range
  // phone. It's done ahead, while the page is idle after loading (see below), so the first click, tap or key press
  // only has to wire up the nodes and start them. The context starts suspended and waits for that, even where the
  // browser would let it play now. No sources start before it, since Chrome warns about each one that does.
  function prepare() {
    if (parts || ctx || typeof AudioContext === 'undefined') return;
    // A bigger buffer than the smallest the device can do: the sound arrives a little later, but the audio thread
    // can ride out a busy frame instead of breaking up. Phones get the biggest.
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    const context = new AudioContext({ latencyHint: coarse ? 'playback' : 'balanced' });
    context.suspend();
    parts = {
      context,
      pink: noiseBuffer(context, 8, 'pink', 2),
      brown: noiseBuffer(context, 6, 'brown', 1),
      reverb: new ConvolverNode(context, { buffer: impulse(context, 3, Math.random) }),
    };
    renderEffects(context.sampleRate, parts, samples);
  }

  function start() {
    prepare();
    if (!parts) return; // no Web Audio
    ({ context: ctx, pink, brown, reverb } = parts);
    parts = null;
    const context = ctx;

    // master ──► highpass ──► limiter ──► speakers. Music and ambience pass through the horizon filter first,
    // which closes when you fall in; effects and the reverb skip it. The highpass drops rumble below what
    // speakers can play, which would only eat into the limiter's headroom.
    const limiter = new DynamicsCompressorNode(ctx, { threshold: -8, knee: 4, ratio: 16, attack: 0.002, release: 0.2 });
    limiter.connect(ctx.destination);
    const floor = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 30 });
    floor.connect(limiter);
    master = new GainNode(ctx, { gain: 0 });
    master.connect(floor);
    glide(master.gain, AUDIO.master, 0.4);
    horizon = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: OPEN, Q: 0.7 });
    horizon.connect(master);
    musicBus = new GainNode(ctx, { gain: loudness('music', levels.music) });
    musicBus.connect(horizon);
    ambience = new GainNode(ctx, { gain: loudness('ambience', levels.ambience) });
    ambience.connect(horizon);
    effects = new GainNode(ctx, { gain: loudness('effects', levels.effects) });
    effects.connect(master);
    reverb.connect(effects);

    // Wind: the hiss of drifting through space, brighter and louder the faster you go.
    wind = { filter: new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 350, Q: 0.9 }), gain: new GainNode(ctx, { gain: 0 }) };
    loopNoise(pink).connect(wind.filter).connect(wind.gain).connect(ambience);
    wobble(0.05, 120, wind.filter.frequency);

    // Rumble: a low roar that gets heavier as you grow.
    rumble = new GainNode(ctx, { gain: 0 });
    loopNoise(brown).connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 110 })).connect(rumble).connect(ambience);

    // Tension: two low sawtooths a semitone apart, growling and throbbing faster as you near something heavier.
    tension = {
      filter: new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 80, Q: 3 }),
      throb: new GainNode(ctx, { gain: 0.6 }),
      gain: new GainNode(ctx, { gain: 0 }),
    };
    for (const note of [28, 29]) {
      const growl = new OscillatorNode(ctx, { type: 'sawtooth', frequency: midi(note) });
      growl.connect(tension.filter);
      growl.start();
    }
    tension.filter.connect(tension.throb).connect(tension.gain).connect(ambience);
    tension.rate = wobble(1.5, 0.4, tension.throb.gain);

    // Feeding: a swirl of noise circling at about the disk's pace, with the chosen feeding sound under it.
    vortex = { filter: new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 600, Q: 5 }), gain: new GainNode(ctx, { gain: 0 }) };
    loopNoise(pink).connect(vortex.filter).connect(vortex.gain).connect(effects);
    wobble(0.7, 250, vortex.filter.frequency);
    // Past the Eddington limit, the wind blowing out of your disk hisses over it: bright noise, gusting.
    hiss = { filter: new BiquadFilterNode(ctx, { type: 'highpass', frequency: 3500, Q: 0.8 }), gain: new GainNode(ctx, { gain: 0 }) };
    loopNoise(pink).connect(hiss.filter).connect(hiss.gain).connect(effects);
    wobble(2.3, 900, hiss.filter.frequency);
    feedSend = new GainNode(ctx, { gain: 0.3 });
    feedSend.connect(reverb);
    useFeed();

    score?.then(({ buffer, level }) => {
      if (ctx !== context) return; // disposed while it rendered
      // The buffer runs on past the loop (see renderMusic), so it loops at LOOP rather than at its end.
      music = new AudioBufferSourceNode(ctx, { buffer, loop: true, loopEnd: LOOP });
      const fade = new GainNode(ctx, { gain: 0 });
      fade.gain.setTargetAtTime(level, ctx.currentTime, 1.5);
      music.connect(fade).connect(musicBus);
      music.start();
    });
  }

  function loopNoise(buffer) {
    const source = new AudioBufferSourceNode(ctx, { buffer, loop: true });
    source.start(0, Math.random() * buffer.duration);
    return source;
  }

  // A sine LFO added to `param`, `depth` either side of its value. `wave` swaps in another shape.
  function wobble(rate, depth, param, wave) {
    const lfo = new OscillatorNode(ctx, { frequency: rate });
    if (wave) lfo.setPeriodicWave(wave);
    lfo.connect(new GainNode(ctx, { gain: depth })).connect(param);
    lfo.start();
    return lfo;
  }

  // How to make each of FEEDS, playing into `out`. Each passes the sources it starts to `keep`, so they can be
  // stopped, and returns `follow(feeding)`, which sets it from your feeding rate (0–1) at 20 Hz. Gulps are
  // events instead, fired by update().
  const FEED_SOUNDS = {
    // Crackle: sparse, bright clicks, the original.
    crackle(out, keep) {
      keep(loopNoise(grainBuffer(ctx, 4, 1, 90, [0.0003, 0.0023])))
        .connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 1800 }))
        .connect(out);
      return (f) => glide(out.gain, 0.6 * f ** 1.5);
    },

    // Tuned: noise through narrow filters on D minor chord tones, so it rings like breath across a bottle. The
    // upper three join in as you feed harder.
    tuned(out, keep) {
      const upper = new GainNode(ctx, { gain: 0 });
      const breath = keep(loopNoise(pink));
      for (const [note, high] of [[38, false], [45, false], [50, false], [53, true], [57, true], [62, true]]) {
        breath.connect(new BiquadFilterNode(ctx, { type: 'bandpass', frequency: midi(note), Q: 12 })).connect(high ? upper : out);
      }
      upper.connect(out);
      return (f) => {
        glide(out.gain, 2.5 * f, 0.25);
        glide(upper.gain, f, 0.25);
      };
    },

    // Drone: a low D–A chord, each note a pair of slowly beating oscillators, opening up as you feed.
    drone(out, keep) {
      const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 150, Q: 0.7 });
      filter.connect(out);
      for (const [note, type, level] of [[38, 'sine', 1], [45, 'sine', 0.7], [50, 'triangle', 0.5], [57, 'triangle', 0.3]]) {
        for (const detune of [-5, 5]) {
          const voice = keep(new OscillatorNode(ctx, { type, frequency: midi(note), detune }));
          voice.connect(new GainNode(ctx, { gain: level / 2 })).connect(filter);
          voice.start();
        }
      }
      return (f) => {
        glide(out.gain, 0.12 * f, 0.3);
        glide(filter.frequency, 150 + 1000 * f, 0.3);
      };
    },

    // Rain: fewer, longer grains than the crackle, kept low, and pattering faster as you feed.
    rain(out, keep) {
      const source = keep(loopNoise(grainBuffer(ctx, 4, 2, 45, [0.004, 0.016])));
      source
        .connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 800 }))
        .connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 250 }))
        .connect(out);
      return (f) => {
        glide(out.gain, 3.5 * f);
        glide(source.playbackRate, 0.7 + 0.6 * f);
      };
    },

    // Whoosh: low noise swept around you, left to right and back, swelling each time it passes in front (a
    // cosine at twice the sweep's rate, so it peaks as the pan crosses the middle).
    whoosh(out, keep) {
      const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 350 });
      const swell = new GainNode(ctx, { gain: 0.6 });
      const panner = new StereoPannerNode(ctx);
      keep(loopNoise(brown)).connect(filter).connect(swell).connect(panner).connect(out);
      const around = keep(wobble(0.5, 0.8, panner.pan));
      const pass = keep(wobble(1, 0.4, swell.gain, new PeriodicWave(ctx, { real: [0, 1], imag: [0, 0] })));
      return (f) => {
        const orbit = 0.4 + 0.8 * f; // turns a second
        glide(out.gain, 1.1 * f);
        glide(filter.frequency, 300 + 500 * f);
        glide(around.frequency, orbit, 0.5);
        glide(pass.frequency, 2 * orbit, 0.5);
      };
    },

    // Gulps: the sounds come from gulp(); this only opens their output.
    gulps(out) {
      return (f) => glide(out.gain, f > 0.03 ? 1 : 0, 0.05);
    },
  };

  // Builds the chosen feeding sound, if it isn't already playing, and stops the one before it. Only one is
  // built at a time: keeping all six running, silent but the one you hear, cost the audio thread about a fifth
  // of its work for nothing.
  function useFeed() {
    if (feedSound?.key === feed) return;
    if (feedSound) {
      const { out, sources } = feedSound;
      glide(out.gain, 0, 0.03); // fade out before stopping, so it doesn't click
      for (const source of sources) source.stop(ctx.currentTime + 0.2);
      setTimeout(() => out.disconnect(), 300);
    }
    const out = new GainNode(ctx, { gain: 0 });
    out.connect(effects);
    out.connect(feedSend);
    const sources = [];
    const follow = FEED_SOUNDS[feed](out, (source) => {
      sources.push(source);
      return source;
    });
    feedSound = { key: feed, out, sources, follow };
  }

  // One swallow (see EFFECTS), into the feeding sound's output so it follows it.
  function gulp(f) {
    const buffer = samples.get(`gulp${Math.floor(Math.random() * GULPS.length)}`);
    if (!buffer) return;
    const level = new GainNode(ctx, { gain: 0.25 * (0.4 + 0.6 * f) });
    const source = new AudioBufferSourceNode(ctx, { buffer });
    source.connect(level).connect(feedSound.out);
    source.start();
    shots.add({ nodes: [level, source], until: ctx.currentTime + buffer.duration + 0.1 });
  }

  function unlock() {
    if (muted || document.hidden) return;
    if (!ctx) start();
    if (ctx && ctx.state !== 'running') ctx.resume();
    unlocked = ctx !== null;
  }

  // No sound while the tab is hidden; the game is paused then anyway. A context no click has started yet can't
  // be resumed, so it waits for one.
  function onVisibility() {
    if (!ctx) return;
    if (document.hidden) ctx.suspend();
    else if (!muted && unlocked) ctx.resume();
  }

  for (const type of UNLOCK_EVENTS) window.addEventListener(type, unlock, { capture: true, passive: true });
  document.addEventListener('visibilitychange', onVisibility);

  // Muted, nothing is made until you unmute, so muted audio costs nothing.
  const ahead = () => !muted && prepare();
  const preparing = window.requestIdleCallback ? requestIdleCallback(ahead, { timeout: 2000 }) : setTimeout(ahead, 500);

  // Its tab in the settings menu: the master mute, a slider for each of VOLUMES, then the feeding sounds.
  function buildMenu() {
    const page = settings.addTab('Sound');
    const sound = settings.addSwitch(page, 'Sound', 'M toggles', (on) => setMuted(!on));
    const volume = settings.addGroup(page, 'Volume');
    const sliders = {};
    for (const { key, label, title } of VOLUMES) sliders[key] = settings.addSlider(volume, label, title, (level) => setLevel(key, level));

    // Which feeding sound plays. Picking one (even the current one) plays it for a moment.
    const feeding = settings.addGroup(page, 'Feeding');
    feeding.classList.add('bh-columns');
    const choices = settings.addChoices(feeding, FEEDS, chooseFeed);

    return {
      draw() {
        sound.checked = !muted;
        for (const { key } of VOLUMES) sliders[key].value = String(Math.round(levels[key] * 100));
        choices[feed].checked = true;
        // The sliders only matter while the sound is on, and the feeding sounds while effects can be heard.
        volume.classList.toggle('dim', muted);
        feeding.classList.toggle('dim', muted || levels.effects === 0);
      },
    };
  }
  menu.draw();

  // Moving a slider. Effects plays the feeding sound while you move it, so there's something to hear it by.
  function setLevel(key, level) {
    levels[key] = level;
    writeChoice(volumeStorage(key), String(level));
    menu.draw();
    if (!ctx) return;
    const bus = { music: musicBus, ambience, effects }[key];
    glide(bus.gain, loudness(key, level), 0.05);
    if (key === 'effects') previewUntil = Math.max(previewUntil, ctx.currentTime + 0.6);
  }

  function chooseFeed(key) {
    feed = key;
    writeChoice(FEED_STORAGE, key);
    menu.draw();
    if (!ctx) return;
    useFeed();
    previewUntil = ctx.currentTime + PREVIEW;
  }

  function setMuted(value) {
    muted = value;
    writeFlag(MUTE_STORAGE, value);
    menu.draw();
    if (muted) {
      if (!ctx) return;
      glide(master.gain, 0, 0.05);
      setTimeout(() => muted && ctx?.suspend(), 250); // fade out first, then stop the audio thread
    } else {
      if (!ctx) start();
      if (!ctx) return; // no Web Audio
      ctx.resume();
      unlocked = true;
      glide(master.gain, AUDIO.master, 0.1);
    }
  }

  // Plays one sound effect from `samples`: panned, partly sent to the reverb. Once it's over, prune() takes it out
  // of the mix. reset() silences any still ringing. Until the effects have rendered (a moment after loading),
  // there's nothing to play.
  function shot(name, wet, pan = 0, level = 1) {
    const buffer = samples.get(name);
    if (!buffer) return;
    const out = new GainNode(ctx, { gain: level });
    const panner = new StereoPannerNode(ctx, { pan });
    const send = new GainNode(ctx, { gain: wet });
    const source = new AudioBufferSourceNode(ctx, { buffer });
    source.connect(out).connect(panner).connect(effects);
    panner.connect(send).connect(reverb);
    source.start();
    shots.add({ nodes: [out, panner, send, source], until: ctx.currentTime + buffer.duration + 0.1 });
  }

  // Disconnects the sound effects that are over. Even silent, every one left plugged into the mix costs the
  // audio thread a little on every block (Chrome doesn't drop them itself), and over a long game they pile up
  // until the sound breaks up. Every effect goes through shot(), or adds itself to `shots` (gulp()).
  function prune() {
    for (const shot of shots) {
      if (shot.until > ctx.currentTime) continue;
      for (const node of shot.nodes) node.disconnect();
      shots.delete(shot);
    }
  }

  // Left to right (-0.8..0.8), where `position` is from `listener` as the camera faces.
  function panOf(position, listener) {
    offset.subVectors(position, listener.position).setY(0);
    const distance = offset.length();
    right.setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
    return distance > 0 ? 0.8 * clamp(offset.dot(right) / distance, -1, 1) : 0;
  }

  // A star crossing your shadow, louder when many land at once.
  function chime(count) {
    const level = 0.06 + 0.1 * Math.min(1, Math.log2(1 + count) / 6);
    shot(`chime${Math.floor(Math.random() * PENTATONIC.length)}`, 0.4, Math.random() * 1.2 - 0.6, level);
  }

  return {
    get muted() {
      return muted;
    },

    // Returns the new state.
    toggleMute() {
      setMuted(!muted);
      return muted;
    },

    // Every frame, with the frame's real delta. `danger` is the HUD's (0 when you're safe), `stars` how many
    // stars you absorbed this frame, and `timeScale` how fast the game runs (below 1 while a hint slows it).
    update(delta, { player, danger, stars, timeScale = 1 }) {
      if (ctx) prune();
      if (!running()) {
        starCredit = 0;
        return;
      }
      const alive = player.state === 'alive';
      const previewing = ctx.currentTime < previewUntil;
      const feeding = Math.max(alive ? player.appetite : 0, previewing ? 0.85 : 0);

      // Chimes are rate-limited: a frame's worth of stars rings once, and a flood of them rings no faster.
      starCredit += stars;
      chimeWait -= delta;
      if (starCredit > 0 && chimeWait <= 0) {
        chime(starCredit);
        starCredit = 0;
        chimeWait = 0.06 + 0.16 * Math.random();
      }

      // Gulps are events too, quicker the harder you feed.
      gulpWait -= delta;
      if (feed === 'gulps' && feeding > 0.03 && gulpWait <= 0) {
        gulp(feeding);
        gulpWait = (0.8 + 0.4 * Math.random()) / (1 + 3 * feeding);
      }

      // The layers follow the game at 20 Hz, which is plenty for gains that glide anyway.
      sinceGlide += delta;
      if (sinceGlide < 0.05) return;
      sinceGlide = 0;

      const speed = alive ? player.velocity.length() / ((THRUST / DRAG) * player.shadow) : 0; // 1 at top speed
      const threat = alive ? smoothstep(danger, 0.2, 1) : 0;
      const weight = Math.min(Math.log10(Math.max(player.mass, 1)), 5); // 0 at the start, 5 from tier 8 on

      glide(wind.filter.frequency, 350 + 450 * speed);
      glide(wind.gain.gain, 0.05 + 0.1 * Math.min(speed, 1.8));
      glide(rumble.gain, alive ? 0.15 + 0.08 * weight : 0.1, 0.5);
      glide(vortex.filter.frequency, 500 + 1500 * feeding, 0.3);
      glide(vortex.gain.gain, 0.3 * feeding);
      const blowing = alive ? player.outflow : 0;
      glide(hiss.filter.frequency, 3000 + 3000 * blowing, 0.3);
      glide(hiss.gain.gain, 0.35 * Math.sqrt(blowing), 0.2);
      feedSound.follow(feeding);
      glide(tension.filter.frequency, 70 + 450 * threat, 0.3);
      glide(tension.rate.frequency, 1.5 + 5 * threat, 0.3);
      glide(tension.gain.gain, 0.45 * threat * threat, 0.3);
      glide(musicBus.gain, loudness('music', levels.music) * (1 - 0.4 * threat), 0.5); // the music backs off when it's dangerous

      // Slow motion: the music drags down to half speed and the world goes muffled. Once you're falling in,
      // fall() and swallowed() have these instead.
      if (alive) {
        const stall = 1 - timeScale;
        if (music) glide(music.playbackRate, 1 - 0.5 * stall, 0.2);
        glide(horizon.frequency, OPEN * (SLOWED / OPEN) ** stall, 0.2);
      }
    },

    // A black hole starts falling into you. `share` is its mass as a share of yours.
    pull(share) {
      if (running()) shot('pull', 0.4, 0, clamp(Math.sqrt(2 * share), 0.4, 1));
    },

    // You swallowed a black hole. `share` is its mass as a share of yours, after the meal.
    devour(share) {
      if (!running()) return;
      const size = clamp(Math.sqrt(2 * share), 0.4, 1);
      shot('devour', 0.5, 0, size);
      shot('reward', 0.8, 0, size);
    },

    // A black hole near you changed sides: two hummed notes, up a fourth if you now outweigh it, or down a
    // tritone if it now outweighs you.
    sideChange(prey) {
      if (running()) shot(prey ? 'sideUp' : 'sideDown', 0.6);
    },

    // You crossed a shadow, or something heavier caught you. Time slows and the universe goes dark.
    fall() {
      if (!ctx) return;
      glide(horizon.frequency, 300, 0.6);
      if (music) glide(music.playbackRate, 0.35, 1);
      if (running()) shot('fall', 0.5);
    },

    // You're gone. One last thud, and the music sinks to a crawl.
    swallowed() {
      if (!ctx) return;
      glide(horizon.frequency, 180, 1);
      if (music) glide(music.playbackRate, 0.25, 2);
      if (running()) shot('swallowed', 0.8);
    },

    // Two other black holes merged at `position`: a muffled thud, quieter the further it is from you.
    distant(position, player) {
      if (!running() || player.state !== 'alive') return;
      const distance = offset.subVectors(position, player.position).setY(0).length();
      const volume = heardFrom(distance, player.shadow);
      if (volume >= MERGER.quiet) shot('distant', 0.7, panOf(position, player), volume);
    },

    // Two black holes merged at `position`, heard by `listener` (you, or whatever swallowed you): the chirp of
    // their gravitational waves, at `strength` (0..1, see mergerStrength() in config.js), panned toward it.
    chirp(position, listener, strength) {
      if (running()) shot('chirp', 0.6, panOf(position, listener), strength);
    },

    // Silences anything still ringing and lifts the horizon filter.
    reset() {
      starCredit = 0;
      if (!ctx) return;
      for (const shot of shots) {
        shot.nodes[0].gain.setTargetAtTime(0, ctx.currentTime, 0.03); // each one's output, a gain
        shot.until = Math.min(shot.until, ctx.currentTime + 0.2); // pruned once it has faded
      }
      glide(horizon.frequency, OPEN, 0.4);
      if (music) glide(music.playbackRate, 1, 0.6);
    },

    dispose() {
      if (window.cancelIdleCallback) cancelIdleCallback(preparing);
      else clearTimeout(preparing);
      for (const type of UNLOCK_EVENTS) window.removeEventListener(type, unlock, { capture: true });
      document.removeEventListener('visibilitychange', onVisibility);
      parts?.context.close();
      ctx?.close();
      ctx = null;
    },
  };
}

// --- Sound effects -----------------------------------------------------------------
//
// Every sound effect is rendered once, offline, into a mono buffer, and played from it: one source node each,
// instead of the dozen oscillators, gains and filters it takes to synthesise one. Chimes come several times a
// second while you feed, and synthesised live they were most of the audio thread's work: rendering 20 s at
// 8 a second took 5.8 s, against 2.1 s from buffers. On a phone the sound broke up whenever you fed.
//
// Each recipe plays into `out` from time 0, using `noises` ({ pink, brown }), and lasts `length` seconds.
// Its level, pan and reverb are set when it plays (shot() in createAudio()).
const GULPS = [45, 50, 53]; // A2, D3, F3
const EFFECTS = {
  // A star crossing your shadow: a short low hum from the pentatonic scale, one buffer for each note.
  ...Object.fromEntries(PENTATONIC.map((note, i) => [`chime${i}`, { length: 1.1, play: (c, out) => hum(c, out, 0, midi(note), 1, 0.08, 1.1) }])),

  // One swallow: a low note sliding down into place, with a soft muffled click at the start.
  ...Object.fromEntries(
    GULPS.map((note, i) => [
      `gulp${i}`,
      {
        length: 0.36,
        play(c, out, { brown }) {
          const body = new GainNode(c, { gain: 0 });
          body.gain.setValueAtTime(0, 0);
          body.gain.linearRampToValueAtTime(1, 0.015);
          body.gain.exponentialRampToValueAtTime(0.0001, 0.35);
          body.connect(out);
          const f = midi(note);
          for (const [type, gain] of [['sine', 1], ['triangle', 0.3]]) {
            const slide = tone(c, type, f * 1.8, 0, 0.35);
            sweep(slide.frequency, 0, f * 1.8, f, 0.12);
            slide.connect(new GainNode(c, { gain })).connect(body);
          }
          const click = new GainNode(c, { gain: 0 });
          envelope(click.gain, 0, [[0, 0], [0.008, 0.4], [0.08, 0]]);
          noise(c, brown, 0, 0.1).connect(new BiquadFilterNode(c, { type: 'lowpass', frequency: 500 })).connect(click).connect(out);
        },
      },
    ]),
  ),

  // A black hole starts falling into you: a rising rush of air, and a tone sliding up under it.
  pull: {
    length: 0.9,
    play(c, out, { pink }) {
      const filter = new BiquadFilterNode(c, { type: 'bandpass', Q: 2 });
      sweep(filter.frequency, 0, 180, 2600, 0.8);
      const rush = new GainNode(c, { gain: 0 });
      envelope(rush.gain, 0, [[0, 0], [0.6, 0.5], [0.85, 0]]);
      noise(c, pink, 0, 0.9).connect(filter).connect(rush).connect(out);

      const rise = tone(c, 'sine', 90, 0, 0.9);
      sweep(rise.frequency, 0, 90, 360, 0.8);
      const level = new GainNode(c, { gain: 0 });
      envelope(level.gain, 0, [[0, 0], [0.6, 0.15], [0.85, 0]]);
      rise.connect(level).connect(out);
    },
  },

  // You swallowed a black hole: a deep thud, and an open chord hummed upward over it.
  devour: { length: 2.2, play: (c, out, noises) => boom(c, out, noises, { from: 120, to: 32, length: 2.2, level: 0.9, grit: 0.7, bright: 2500 }) },
  reward: { length: 4, play: (c, out) => REWARD.forEach((note, i) => hum(c, out, 0.05 + i * 0.08, midi(note), 0.08, 0.4, 3.5)) },

  // A black hole near you changed sides: up a fourth if you now outweigh it, or down a tritone if it now
  // outweighs you.
  sideUp: { length: 1.6, play: (c, out) => SIDE_UP.forEach((note, i) => hum(c, out, i * 0.14, midi(note), 0.1, 0.04, 1.4)) },
  sideDown: { length: 1.6, play: (c, out) => SIDE_DOWN.forEach((note, i) => hum(c, out, i * 0.14, midi(note), 0.1, 0.04, 1.4)) },

  // You crossed a shadow, or something heavier caught you: stretched thin, a falling tone that wavers more and
  // more, over a roar that builds as you go.
  fall: {
    length: 3,
    play(c, out, { brown }) {
      const whine = new BiquadFilterNode(c, { type: 'lowpass', Q: 2 });
      sweep(whine.frequency, 0, 2400, 160, 2.6);
      const level = new GainNode(c, { gain: 0 });
      envelope(level.gain, 0, [[0, 0], [0.3, 0.2], [1.8, 0.2], [2.8, 0]]);
      whine.connect(level).connect(out);
      const vibrato = new GainNode(c, { gain: 0 });
      envelope(vibrato.gain, 0, [[0, 0], [2.5, 80]]); // cents
      tone(c, 'sine', 7, 0, 2.8).connect(vibrato);
      for (const detune of [-15, 15]) {
        const saw = tone(c, 'sawtooth', 330, 0, 2.8);
        saw.detune.value = detune;
        sweep(saw.frequency, 0, 330, 41, 2.6);
        vibrato.connect(saw.detune);
        saw.connect(whine);
      }

      const filter = new BiquadFilterNode(c, { type: 'lowpass' });
      sweep(filter.frequency, 0, 150, 1200, 2);
      const roar = new GainNode(c, { gain: 0 });
      envelope(roar.gain, 0, [[0, 0], [1.8, 0.6], [3, 0]]);
      noise(c, brown, 0, 3).connect(filter).connect(roar).connect(out);
    },
  },

  // You're gone: one last thud.
  swallowed: { length: 4, play: (c, out, noises) => boom(c, out, noises, { from: 75, to: 22, length: 4, level: 1, grit: 0.8, bright: 900 }) },

  // Two black holes merged: their gravitational waves' chirp. An inspiral rising ever faster in pitch and loudness
  // up to the merger, then a short ringdown at the pitch it reached.
  chirp: { length: 1.4, play: (c, out) => chirp(c, out, { from: 50, to: 330, merge: 0.75, ring: 0.12 }) },

  // Two other black holes merged: a muffled thud.
  distant: { length: 2, play: (c, out, noises) => boom(c, out, noises, { from: 90, to: 30, length: 2, level: 0.6, grit: 0.5, bright: 500 }) },
};

// Renders each of EFFECTS into `samples`, one after another, at the live context's `rate` so they play without
// resampling. It runs on the browser's audio rendering thread, so it doesn't hold up the game.
async function renderEffects(rate, noises, samples) {
  if (typeof OfflineAudioContext === 'undefined') return;
  for (const [name, { length, play }] of Object.entries(EFFECTS)) {
    const offline = new OfflineAudioContext(1, Math.ceil(length * rate), rate);
    play(offline, offline.destination, noises);
    samples.set(name, await offline.startRendering());
  }
}

// A deep thud: a sine dropping in pitch (with an octave above it, for small speakers) over a burst of darkening
// noise.
function boom(c, out, { brown }, { from, to, length, level, grit, bright }) {
  const body = new GainNode(c, { gain: 0 });
  body.gain.setValueAtTime(0, 0);
  body.gain.linearRampToValueAtTime(level, 0.008);
  body.gain.exponentialRampToValueAtTime(0.0001, length);
  body.connect(out);
  for (const [type, octave, gain] of [['sine', 1, 1], ['triangle', 2, 0.3]]) {
    const drop = tone(c, type, from * octave, 0, length);
    sweep(drop.frequency, 0, from * octave, to * octave, length * 0.4);
    drop.connect(new GainNode(c, { gain })).connect(body);
  }

  const filter = new BiquadFilterNode(c, { type: 'lowpass', Q: 0.5 });
  sweep(filter.frequency, 0, bright, 60, length * 0.8);
  const hiss = new GainNode(c, { gain: 0 });
  hiss.gain.setValueAtTime(0, 0);
  hiss.gain.linearRampToValueAtTime(grit, 0.01);
  hiss.gain.exponentialRampToValueAtTime(0.0001, length);
  noise(c, brown, 0, length).connect(filter).connect(hiss).connect(out);
}

// A gravitational wave's chirp, sped up into hearing: as two black holes spiral together their orbit's pitch rises
// as (time left)^-3/8 and its loudness as pitch^2/3, from `from` Hz to `to` Hz at `merge` seconds. Then the merged
// hole rings down, a tone a little higher dying away with time constant `ring`. An octave above, quieter, for
// small speakers.
function chirp(c, out, { from, to, merge, ring }) {
  const steps = 128;
  const end = 1 - (from / to) ** (8 / 3); // the share of the time to coalescence the sweep runs for
  const pitch = new Float32Array(steps);
  const loudness = new Float32Array(steps);
  for (let i = 0; i < steps; i++) {
    pitch[i] = from * (1 - (end * i) / (steps - 1)) ** -0.375;
    loudness[i] = 0.6 * (pitch[i] / to) ** (2 / 3) * Math.min(1, i / 12); // faded in, so it doesn't click
  }
  const body = new GainNode(c, { gain: 0 });
  body.gain.setValueCurveAtTime(loudness, 0, merge);
  body.gain.setTargetAtTime(0, merge + 0.001, ring); // just after the curve, which can't overlap other events
  body.connect(out);
  for (const [type, octave, gain] of [['sine', 1, 1], ['triangle', 2, 0.25]]) {
    const wave = tone(c, type, from * octave, 0, merge + ring * 8);
    wave.frequency.setValueCurveAtTime(pitch.map((f) => f * octave), 0, merge);
    wave.frequency.setTargetAtTime(to * 1.15 * octave, merge + 0.001, ring);
    wave.connect(new GainNode(c, { gain })).connect(body);
  }
}

// --- Synthesis helpers (for live and offline contexts alike) ------------------------

// A stretch of looping noise from `buffer`, starting somewhere random in it.
function noise(ctx, buffer, time, duration) {
  const source = new AudioBufferSourceNode(ctx, { buffer, loop: true });
  source.start(time, Math.random() * buffer.duration);
  source.stop(time + duration);
  return source;
}

// Linear ramps through [seconds after `time`, value] pairs.
function envelope(param, time, points) {
  param.setValueAtTime(points[0][1], time + points[0][0]);
  for (let i = 1; i < points.length; i++) param.linearRampToValueAtTime(points[i][1], time + points[i][0]);
}

function sweep(param, time, from, to, duration) {
  param.setValueAtTime(from, time);
  param.exponentialRampToValueAtTime(to, time + duration);
}

function tone(ctx, type, frequency, time, duration) {
  const oscillator = new OscillatorNode(ctx, { type, frequency });
  oscillator.start(time);
  oscillator.stop(time + duration);
  return oscillator;
}

// A hummed tone with no strike: two sines a few cents apart, so it beats slowly, with quiet second and third
// harmonics, swelling in over `attack` and dying away by `length`.
function hum(ctx, out, time, frequency, level, attack, length) {
  const amp = new GainNode(ctx, { gain: 0 });
  amp.gain.setValueAtTime(0, time);
  amp.gain.linearRampToValueAtTime(level, time + attack);
  amp.gain.exponentialRampToValueAtTime(0.0001, time + length);
  amp.connect(out);
  for (const [harmonic, detune, gain] of [[1, -4, 0.4], [1, 4, 0.4], [2, 0, 0.15], [3, 0, 0.05]]) {
    const partial = tone(ctx, 'sine', frequency * harmonic, time, length);
    partial.detune.value = detune;
    partial.connect(new GainNode(ctx, { gain })).connect(amp);
  }
}

// Noise that loops without a click: the extra second past the end is crossfaded (at equal power) into the start.
function noiseBuffer(ctx, seconds, color, channels) {
  const rate = ctx.sampleRate;
  const length = Math.floor(seconds * rate);
  const fade = rate;
  const buffer = ctx.createBuffer(channels, length, rate);
  const raw = new Float32Array(length + fade);
  for (let c = 0; c < channels; c++) {
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let last = 0;
    for (let i = 0; i < raw.length; i++) {
      const white = Math.random() * 2 - 1;
      if (color === 'brown') {
        last = (last + 0.02 * white) / 1.02;
        raw[i] = last * 3.5;
      } else {
        // Paul Kellet's economy pink filter.
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        raw[i] = (b0 + b1 + b2 + white * 0.1848) * 0.11;
      }
    }
    const data = buffer.getChannelData(c);
    data.set(raw.subarray(0, length));
    for (let i = 0; i < fade; i++) {
      const angle = (i / fade) * (Math.PI / 2);
      data[i] = raw[i] * Math.sin(angle) + raw[length + i] * Math.cos(angle);
    }
  }
  return buffer;
}

// Sparse, random grains, each a tiny burst of decaying noise: `density` a second, each fading over somewhere
// between `shortest` and `longest` seconds. Short grains crackle like embers; longer ones patter like rain.
function grainBuffer(ctx, seconds, channels, density, [shortest, longest]) {
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(channels, Math.floor(seconds * rate), rate);
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c);
    let level = 0;
    let decay = 0;
    for (let i = 0; i < data.length; i++) {
      if (Math.random() < density / rate) {
        level = Math.random() ** 2;
        decay = Math.exp(-1 / (rate * (shortest + (longest - shortest) * Math.random())));
      }
      data[i] = (Math.random() * 2 - 1) * level;
      level *= decay;
    }
  }
  return buffer;
}

// A stereo impulse response for the reverb: noise that fades by 60 dB over `seconds` and darkens as it goes.
function impulse(ctx, seconds, random) {
  const length = Math.floor(seconds * ctx.sampleRate);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    let smooth = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      smooth += (random() * 2 - 1 - smooth) * (0.55 - 0.5 * t); // a one-pole lowpass that closes over time
      data[i] = smooth * Math.exp(-6.9 * t);
    }
  }
  return buffer;
}

// --- The music loop -------------------------------------------------------------

// Detuned sawtooths spread left and right, filtered dark, swelling in and out over one chord.
function pad(ctx, out, notes, start, length) {
  const filter = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0.8 });
  filter.frequency.setValueAtTime(250, start);
  filter.frequency.exponentialRampToValueAtTime(1000, start + length * 0.5);
  filter.frequency.exponentialRampToValueAtTime(300, start + length + 5);
  const gain = new GainNode(ctx, { gain: 0 });
  envelope(gain.gain, start, [[0, 0], [3.5, 1], [length + 0.5, 1], [length + 5, 0]]);
  filter.connect(gain).connect(out);
  for (const note of notes) {
    for (const pan of [-0.6, 0.6]) {
      const saw = tone(ctx, 'sawtooth', midi(note), start, length + 5);
      saw.detune.value = pan * 12; // ±7 cents
      saw.connect(new GainNode(ctx, { gain: 0.035 })).connect(new StereoPannerNode(ctx, { pan })).connect(filter);
    }
  }
}

// The chord's root, low, with a soft octave above it.
function drone(ctx, out, note, start, length) {
  const gain = new GainNode(ctx, { gain: 0 });
  envelope(gain.gain, start, [[0, 0], [3, 0.09], [length + 0.5, 0.09], [length + 5, 0]]);
  gain.connect(out);
  tone(ctx, 'sine', midi(note), start, length + 5).connect(gain);
  tone(ctx, 'triangle', midi(note + 12), start, length + 5).connect(new GainNode(ctx, { gain: 0.5 })).connect(gain);
}

// Quiet triangles an octave above the pad's top notes that fade in late and linger: the air above it.
function shimmer(ctx, out, notes, start, length) {
  const gain = new GainNode(ctx, { gain: 0 });
  envelope(gain.gain, start, [[0, 0], [5, 1], [length + 1, 1], [length + 6, 0]]);
  gain.connect(out);
  for (const note of notes.slice(-3)) {
    tone(ctx, 'triangle', midi(note + 12), start, length + 6).connect(new GainNode(ctx, { gain: 0.012 })).connect(gain);
  }
}

// Renders the loop offline. Whatever is still sounding when it ends (the last chord's release, the hums,
// reverb) is folded back onto its start, which is exactly what the next time round would have heard, so it
// loops without a seam.
async function renderMusic() {
  const offline = new OfflineAudioContext(2, (LOOP + TAIL) * MUSIC_RATE, MUSIC_RATE);
  const random = mulberry32(MUSIC_SEED);

  const reverb = new ConvolverNode(offline, { buffer: impulse(offline, 6, random) });
  reverb.connect(offline.destination);
  const bus = (dry, wet) => {
    const node = new GainNode(offline);
    node.connect(new GainNode(offline, { gain: dry })).connect(offline.destination);
    node.connect(new GainNode(offline, { gain: wet })).connect(reverb);
    return node;
  };
  const pads = bus(0.7, 0.6);
  const lows = bus(1, 0.2);
  const air = bus(0.3, 1);
  const hums = bus(0.7, 0.6);

  CHORDS.forEach(([bass, voicing], i) => {
    const start = i * CHORD_TIME;
    pad(offline, pads, voicing, start, CHORD_TIME);
    drone(offline, lows, bass, start, CHORD_TIME);
    shimmer(offline, air, voicing, start, CHORD_TIME);

    // A few of the chord's tones, hummed at the pad's own pitch and swelling out of it, at loose, unhurried
    // intervals.
    for (let t = start + 0.8 + random() * 1.5; t < start + CHORD_TIME - 0.3; t += 1.1 + random() * 1.8) {
      if (random() < 0.25) continue;
      const note = voicing[Math.floor(random() * voicing.length)];
      const level = 0.075 + 0.075 * random();
      const length = 4 + 2 * random();
      hum(offline, hums, t, midi(note), level, 1, length);
    }
  });

  // The tail is folded in place, and the buffer is played up to LOOP and no further. It's normalised by the gain
  // it's played at, { buffer, level }, rather than by rescaling it: going over every sample again, or copying
  // them into a buffer of their own, would hold up the game for a moment on a phone.
  const buffer = await offline.startRendering();
  const length = LOOP * MUSIC_RATE;
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = length; i < data.length; i++) data[i - length] += data[i];
    for (let i = 0; i < length; i++) {
      const sample = data[i];
      if (sample > peak) peak = sample;
      else if (-sample > peak) peak = -sample;
    }
  }
  return { buffer, level: 0.9 / peak };
}
