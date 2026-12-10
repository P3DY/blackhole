# Improvements

Known bugs and suggested improvements that haven't been made yet, from reviews of the code, a short play-through, and an investigation into stuttering on mid-range phones. They're roughly in order of priority within each section. Function names are a safer guide than line numbers, which drift.

When you fix one, take it out of this list, and update the other docs if it changes what they describe.

## Bugs

None known.

## Balance

From playing the opening for a couple of minutes on a desktop, with the mouse.

- **Skipping ahead beats the main path.** A star is worth its galaxy's `STARS_MASS` × arrival mass divided by its star count, whoever eats it, so a Cartwheel star is worth about 17× a Sextans Dwarf star (0.0021 against 0.00012). Cartwheel (tier 2.6) is 22.3 from the start with a radius of 13.6, so its rim is under 5 from the starting galaxy's. Flying in a straight line along that rim for about 50 s took a new player from 1.0 to 5.5, past tier 1's arrival mass, without eating the home galaxy. The risk is small: Cartwheel's core has a danger radius of about 1.5 against a mass-1 player, in a galaxy 13.6 wide, and no rival hunts anything under a quarter of its mass. The same holds at every scale, since the mass a reach sweeps up grows with the galaxy's radius. Pick one:
  - cap what a star gives as a share of the eater's mass (in `capture()` or where `disk.js` adds it up), so stars from far above your tier are worth no more than ones your size;
  - make stars from a field more than a tier or so above you too heavy to pull loose, as faded fields already can't be eaten (`capture.js`);
  - keep it as a strategy but make it dangerous: a wider danger radius for cores far heavier than you, or rivals that take small prey when it strays into their galaxy;
  - or only move Cartwheel away from the start (`SIDE_TRIPS`, which reshuffles the opening), which hides the shortcut without closing it.

## Gameplay and UX

Everything here should follow [Keeping it immersive](gameplay.md#keeping-it-immersive): say it in the world first, only when it matters, on request, fading with familiarity, and with bookkeeping kept out of play. The items below are written that way.

- **Rings on request: a cleaner screen at rest.** The goal is as little drawn over the sky as possible. The idea is to hide the rings and other aids by default and show them while a key is held. How to do it without losing what they're for:
  - **Use the look key, not a new key.** Tab already means "show me the aids": hold it for the labels, longer for the map. On touch it's a hold on the mass readout, and on a gamepad it'll be a face button (M10). Adding the rings to it keeps one gesture to learn. Alt is a poor fit: on Windows a lone Alt press moves focus to the browser's menu, Alt+Tab switches windows, and it has no touch or gamepad equivalent.
  - **Hidden at rest, never hidden in danger.** The solid ring marks the point of no return. If it's hidden, the first time you find it is by crossing it. So it should still fade in on its own when it matters ([Keeping it immersive](gameplay.md#keeping-it-immersive), rule 2): while you close in on a heavier hole within a few of its danger radii, or while something hunts you. A prey ring fades in once the hole is within a few of your reach radii. The rest of the time nothing is drawn, and the look key shows every ring in range. This is the `near` and `opacity` logic in `update()`'s step 10 with a tighter range, plus the look key.
  - **Keep the photon ring tint on all the time.** It's light from the hole itself, not interface, and since M8 it carries the red, violet and blue blend. So the balance can still be read with nothing drawn over it.
  - **The same rule for the other aids.** Show edge arrows only for a heavier hole closing on you, or while the look key is held. Fade the mass readout and feeding meter after a few seconds of play, and bring them back while you feed hard, when you reach a new tier, and on the look key or pause. On touch, the readout's hit area stays even when it's faded. Keep the danger vignette and the growl: they're the warning that's left when everything else is hidden.
  - **Fade, don't pop.** Use about 0.3 s, like the labels' `.bh-fade`. A lesson still lights the ring it's explaining even while rings are hidden.
  - **New players need the rings.** This belongs in the Interface setting below. *Guided* always shows rings, and *Minimal* hides them at rest. The M7 look-key lesson can mention that holding the key shows them. An "Always show rings" switch in the Game tab is for anyone who relies on them (for color blindness, the solid and dashed shapes already tell the two sides apart).
- **An Interface setting in the Game tab:** *Minimal* (the compass only when starving, the labels on request as now, and the rings and other aids only when they matter or on the look key, as above) or *Guided* (the compass, labels and rings always on). It starts on Guided, and switches to Minimal once the lessons are done, unless you've chosen.
- **The compass can point you up the shortcut.** It suggests galaxies that expect up to 6× your mass (`COMPASS.fit`), which is how far ahead skipping pays (see [Balance](#balance)). Narrow it if the shortcut is closed.
- **The boost lesson never gives up.** It pulses low in the middle of the screen until you boost, which can be the whole session for someone who doesn't want to burn mass. Retire a control lesson after a few loops unseen (`teach()` in `hints.js`), or the first time you've grown a tier without it.
- **Volume.** Sound, Music and Effects are switches. Sliders for the three buses (`AUDIO.music`, `ambience`, `effects`) would let you turn the music down without losing it.
- **Gamepads.** There's no support. A stick maps straight onto `steerStick()` in `pointer.js` (thrust by how far it's pushed), a trigger onto boost, the right stick onto the camera, Start onto pause, and a face button onto the look key.
- **"Carrying on" fades behind the loading screen.** The note under your mass is shown the moment the saved checkpoint is restored, which can be while "Gathering stars…" still covers the screen, so its 4 s animation is mostly over by the time the game shows. Starting it once the loading screen has gone would let you see where you've been put back to.

## Phones and an Android build

The web version struggles on mid-range and low-end phones, and an Android build is planned. Wrapping the game (Capacitor or Cordova in the System WebView, or a Trusted Web Activity in Chrome) runs it on the same engine as the mobile browser, so it plays no faster there: the [phone performance](#phones) work has to come first whichever way it ships. Everything here helps the web version too.

- **Installed, the game draws under the selfie camera.** Opened from the home screen (`display: fullscreen` in the manifest), the canvas runs into the camera cutout on a real phone and doesn't fit around the notch. The HUD and the gear already keep clear of it with `env(safe-area-inset-*)`, which needs `viewport-fit=cover` (set in `index.html`). Worth trying: `"display": "standalone"` or a `display_override` that keeps the status bar, or keeping fullscreen and drawing the canvas only inside the safe area (a black band beside the camera). Seen on the user's Android phone.
- **In a wrapped build,** the wake lock, the back button and haptics need the platform's own: a keep-awake plugin, the back-button event (in place of the history entries in `settings.js`), and a haptics plugin, which also reaches iOS.
- **Back after a reload.** The back button's history entries (`BACK_GUARDS` in `settings.js`) outlive a reload, and going back to one left by the page before reloads the game rather than opening the menu. It carries on from the checkpoint, so nothing much is lost, but the load is slow on a phone. Marking entries with the page load's own id (`history.state`) and stepping over stale ones with `history.go()` might avoid it.
- **A pull request's preview installs as "Black Hole" too**, the same name and icon as the published game, since `public/manifest.webmanifest` is static. Writing the manifest from `vite.config.js` would let a preview be "Black Hole PR 13".
- **No buzz when you're swallowed.** Haptics mark what you eat, side changes and danger, but being caught yourself is silent in the hand. A long fading buzz with `audio.swallowed()` would close it, if it doesn't feel like a punishment.
- **Before a release that stores saves for good,** close the rest of the save gap under [Robustness](#robustness): a change to `cosmos.js` that keeps a field's star count could still unpack old cell deltas onto the wrong stars.

## Ideas for more game

The larger ideas (a mechanic for each scale, slingshots, rivals with characters, feeding streaks, records and goals, seeded runs and the logbook) have moved to [roadmap.md](roadmap.md), which orders them with the rest of the plan toward a store release.

## Performance

### Phones

- **The gas thins out patchily on Low.** The gas puffs are drawn by the field shader too, so Low draws under half of them, each brightened 2.2×, and some read as separate blobs. Keeping every puff (a field's own `uDensity` of 1 for gas) would cost back some of the fill rate saved, since they're big; brightening them less would dim the gas. Worth a look on a phone, where the screen is small enough that it may not show.
- **Check the presets on real phones.** What each draws (`QUALITY`) and the first launch's thresholds (`FIRST_LOOK`) were chosen headless and on a desktop. A phone may want Low lighter still, or Medium's resolution on Low's stars.
- **Try `pacer.js` on a real phone.** Its thresholds were tuned headless, and a phone that throttles as it heats may need it to give a step back later rather than never.
- **`update()` on a slow CPU.** With the CPU throttled 4×, `update()` took 4–6.5 ms at the median but 12–17 ms at the 95th percentile and 18–31 ms at the 99th, a frame's whole budget at 60 Hz. The software renderer was competing for the same cores, so these are pessimistic. Profiling on a real phone (Chrome remote debugging) would show whether it matters. `disk.update()` and the capture queries are where to look.

### CPU and memory

- **The opening's fields stay in GPU memory** for good, hidden once you outgrow them. Freeing their buffers after they fade, and rebuilding them on Start over or a Retry back into the opening, would save memory late in the game. `reset()` relies on them staying, so this is a bigger change.

## Robustness

- **A cell's saved stars are only checked by count.** Each field in a cell's delta keeps its star count, and one that doesn't match the field built is skipped (`restoreField()` in `stream.js`). But a change that moves a cell's stars without changing how many there are (every cell's gas cloud has 2400 puffs, for one) still unpacks onto other stars, and a cell's core keeps its saved mass and whether it's gone even if the cell's layout changed. A fingerprint of a few of each field's positions, or of the constants that shape the cells, would close it. Until then, bump `SAVE_VERSION` with any change to `cosmos.js` or `buildCellParts()` that keeps the counts.
- **Embedding only works full-window.** `game.js` now follows the renderer's own size and pixel ratio, but `hud.js` (`placeMarker`), `hints.js` (`pin`) and `pointer.js` still use `window.innerWidth` and `innerHeight` and the pointer's client coordinates, and their overlays are fixed to the window. Use the canvas's bounding rect there to embed the game in part of a page. The README says it only works full-window for now.

## Tooling

- **The dev server can be out of reach on Windows.** `vite` listens on `localhost`, which can resolve to `::1` only, and on one machine the Claude desktop app's browser pane (and curl) couldn't connect to it there. `npx vite --host 127.0.0.1` works. A `server.host` in `vite.config.js`, or a second entry in `.claude/launch.json`, would save the detour.
- **Test the fallbacks in the smoke test.** The opening's worker failing (so it's built on the main thread) and IndexedDB being unavailable were checked by hand. The smoke test could block `builder-*.js` with `page.route()` for one pass, and delete `indexedDB` in an init script for another, and check the game still starts with only warnings.
- **Finer timers for the profiler.** Chromium rounds `performance.now()` to 0.1 ms unless the page is cross-origin isolated, so most steps of `?profile` read 0 or 0.1 ms at the median. Serving the dev server with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` would give 5 µs, if nothing the game loads breaks under them (GitHub Pages can't set headers, so previews would stay coarse).
- **More tests.** `test/` covers the pure modules (balance rules, `queryGrid()`, `pack()` / `unpack()`, the disk pool, `cellAt()`, `fits()`), and the smoke test checks a checkpoint's round trip through a reload. A unit test of `restore()` itself would need `game.js`'s closure in a test without WebGL.

## Already done

Since the review:

- **Behaving like a phone app.** The screen stays awake while you play (`wake.js`); hiding the page pauses on every device, and a tap carries on; Android's back button opens and closes the settings menu (history entries in `settings.js`); the phone buzzes, ticks and pulses with what happens near you, with a switch in the Touch tab (`haptics.js`, `HAPTICS`); and a web manifest with icons (`public/`, drawn by `scripts/icons.js`) makes the game installable, full-screen, from an Install button in the Game tab (`install.js`). The smoke test checks the manifest, the pause and the back button on an emulated touch screen.
- **Phones can draw less.** The Video tab has a preset, High, Medium or Low (`QUALITY` in `config.js`), that draws a share of the stars (a hash of each one's index against `uDensity` in the field shader, the rest brightened to keep the glow), runs the bloom at half size with a mip fewer on Low, caps the lens pass at 16 or 8 holes, and sets the resolution. The first launch picks one from the median frame time of its first seconds (`stepsDown()` in `pacer.js`). A 30 fps cap skips frames in `main.js`, and the resolution scaler judges frames against it. The smoke test drives a tier on each preset and checks the fields light the screen on all three, keeping most of High's light.

- **The compass and labels are no longer always on.** The chevron fades in only once you've been starving (`COMPASS.hungry`, `fed` and `starve`: the feeding meter under 8% for 8 s of game time) and fades out once you're feeding again. The labels show while the look key is held (**Tab**, `KEYS.look`, or on touch a finger held on the mass readout for `LABELS.press`), and on their own for `LABELS.flash` (2 s) the first time each hole or place comes up. Both fade over 0.5 s. Checked by playing it headless at tiers 0 and 8 and on an emulated phone.
- **Navigation aids.** A compass at the screen edge points to the galaxy or structure most worth heading for (`compass.js`, tuned by `COMPASS`), and the arrows toward the nearest heavier and the nearest lighter black hole carry its name. Both show how far it is, in seconds at your top speed.
- **Lessons are remembered across reloads**, like checkpoints: which lessons are done and which slowed moments you've seen, in localStorage.
- **A reduced-motion mode** follows `prefers-reduced-motion`: the lessons' gestures stand still, slowed moments light their ring without pulsing, and rings that change sides brighten without swelling.
- **A faster `update()`.** The disk's shader looks each particle's black hole up in a uniform array by slot (`uHoles`, `aSlot`), so only positions are uploaded each frame, and its loop uses `Math.sqrt` instead of `Math.hypot` and `**`. `queryGrid()` no longer makes arrays as it walks. With the CPU throttled 4× at tier 8, `disk.update()` went from 0.9 / 4.9 / 8.0 ms (median / p95 / p99) to 0.4 / 2.5 / 4.8 ms, and the whole of `update()` from 14.4 / 19.9 ms to 9.5 / 13.2 ms at the 95th / 99th percentile.
- **Sound effects are rendered ahead** into buffers, and desktops ask for a slightly bigger audio buffer (`'balanced'`). Chimes synthesised live, several a second while you fed, were most of the audio thread's work, so the music and effects stuttered whenever you fed: 20 s with 8 chimes a second took 5.8 s to render offline, and 2.1 s from buffers. Glides toward the value a param already has are skipped too.
- **Chimes and gulps are disconnected once they end**, like the other effects. Chrome drops unreferenced nodes only when it collects garbage, and until then they kept costing the audio thread.
- **The resolution adapts to the frame rate** (`pacer.js`, on by default in the Video tab): it drops a step at a time while the game runs under about 50 fps, keeps a step only if it helped, and climbs back when there's room. Its thresholds haven't been tried on a real phone yet.
- **Loading.** The opening's stars are built in the worker, behind a loading screen, so the page no longer freezes for 2 s (4× throttled) while it loads. The longest task left is 0.5–0.7 s.
- **Checkpoints survive a reload.** `save.js` keeps the last one in IndexedDB, and the game carries on from it when it starts. The smoke test saves one, reloads and checks that what comes back matches.
- **Leaving keeps your place, and old cell deltas can't land on other stars.** Hiding or closing the page stores where you are unless you're in danger, and the next visit starts paused there (`leave()` in `game.js`), and each cell delta's field keeps its star count, so one that doesn't match is skipped rather than unpacked (`restoreField()`, tested in `test/stream.test.js`).
- **Retry could freeze the game.** `removeHole()` now lets go of anything falling into the hole it removes, and `restore()` does the same for a hole saved falling into something that didn't come back. Checked by making one rival fall into another, removing the eater, then saving and retrying: no errors, and frames kept coming.
- **Place names are part of checkpoints** (`visited`).
- **R needs a hold while you're alive** (`RETRY_HOLD`), and a tap once you've been swallowed.
- **Pause:** P or Esc, and while the settings menu is open.
- **A Video tab:** resolution (the pixel ratio: 2, 1.5 by default on touch screens, or 1), bloom, and full screen. The pixel ratio follows changes in the screen's density.
- **Phones:** `env(safe-area-inset-*)` keeps the gear, the mass readout and place names clear of a notch.
- **Cheaper uploads and copies:** `aAlive` is a byte a star; checkpoints bit-pack the opening's alive flags (2.5 MB down to about 77 KB); the disk uploads colors and scales only when they change; jets simulate and upload only their live stretch; the HUD finds the nearest black holes without sorting a copy of the list and writes to the DOM only on change.
- **A shorter reverb:** the live reverb's impulse is 3 s instead of 4, about a fifth less work for the audio thread.
- **Worker failures** fall back to building cells on the main thread.
- **No WebGL 2:** the page says so instead of staying blank.
- **Tooling:** Vitest unit tests (`npm test`), ESLint (`npm run lint`), a Playwright smoke test (`npm run smoke`), and a Check workflow that runs them and the build on pull requests.

Before that, commit `17f596f` fixed the audio breaking up and the game stalling on phones. `docs/architecture.md` describes the details:

- Sound effects are disconnected once they end. They used to stay in the audio graph until a retry. 300 of them tripled the audio thread's work, so the longer you played, the worse the sound got.
- Only the chosen feeding sound is built. All six used to run, with five of them silent.
- Phones and tablets ask for a bigger audio buffer (`latencyHint: 'playback'`).
- The slow part of the audio (the context, the noise and the reverb) is made while the page is idle. The first tap or key press went from 0.9 s to 60 ms with the CPU throttled 4×.
- The music loops its rendered buffer and sets its level with a gain, instead of rescaling and copying it: 0.4 s down to 60 ms at 4×.
- Every shader is compiled at load, with the composer's buffer bound. The rings' shader used to compile the first time a black hole came near.
- The renderer no longer asks for MSAA, which only ever applied to the composer's final full-screen copy.

## Measured and ruled out

These looked like possible causes of stutter, but weren't:

- **Checkpoint saves** take 5–17 ms with the CPU throttled 4×, a dropped frame at most.
- **Streaming cells** past the opening caused no spikes in `update()` while flying through new cells at tier 10.
- **The hints' CSS animations** (some animate `box-shadow`, which repaints) only run while a lesson is showing.
- **Storing a checkpoint in IndexedDB** takes 19–94 ms from start to stored with the CPU throttled 4×, at tiers 0 and 8, but nearly all of it is waiting on the database: no main-thread task over 50 ms.
- **Garbage collection** isn't behind the big spikes in `update()` it first looked like. Those were the resolution scaler resizing and the end card being built.

## How it was measured

All of it ran headless, with Playwright and the Chromium that comes with it. That Chromium renders WebGL in software (SwiftShader), so frame rates and GPU timings mean nothing, but JavaScript and audio timings do.

- **CPU like a phone's:** `Emulation.setCPUThrottlingRate` at 4 through a CDP session, as DevTools' mid-tier mobile preset does.
- **Long tasks:** a `PerformanceObserver` for `longtask`, together with a CPU profile (`Profiler.start` / `Profiler.stop`). To tell what each task was, the profile's clock was lined up with `performance.now()` by spinning in a uniquely named function at a known time. Then the samples inside each task were tallied by the innermost function from `src/`.
- **Shader compiles:** `renderer.info.programs.length` each frame, and `renderer.properties.get(material).currentProgram` for each object, from `window.blackHole` in a dev build.
- **The audio thread's work:** an init script replaced `window.AudioContext` with a subclass of `OfflineAudioContext` (20 s at 48 kHz). The game built its graph as usual, the render loop was stopped, and `startRendering()` was timed. With the CPU to itself, 20 s of the old graph took about 1.65 s to render and the new one about 0.96 s. Adding 300 leftover effect outputs made the old graph take 4.6 s.
- **`update()` section by section:** now `?profile` (see [Profiling](architecture.md#profiling)). Before it, a temporary patch to `game.js` read `performance.now()` between the steps of the frame (AI and movement, streaming, fields, capture, disk, jets, rings, camera and lenses, HUD, hints, audio) and kept each frame's times, with the Video tab's adapting turned off (`localStorage['black-hole:no-adapt'] = '1'`). Playwright held W, turned and boosted for 90 s at each tier, after a 10 s warm-up at 4× so the audio and the first cells were ready. Then median, 95th and 99th percentiles per section, and each section's share of the slowest 5% of frames.
- **Leftover audio nodes:** an `OfflineAudioContext` rendering 20 s with a reverb and five chimes a second, plus 1,000 chimes that rang in the first second and were then left connected, disconnected, or left with nothing holding them (with and without a forced collection, `--js-flags=--expose-gc`). Keep the nodes out of any array in the unpruned case, or you're measuring held nodes.
- **Autoplay:** Playwright's Chromium allows autoplay by default. Pass `ignoreDefaultArgs: ['--autoplay-policy=no-user-gesture-required']` to see the context wait for the first input, and watch the console for Chrome's "The AudioContext was not allowed to start" warnings.
