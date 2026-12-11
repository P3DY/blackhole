# Architecture

How the code is put together: what runs each frame, how everything is drawn, how the endless universe past the opening is built around you, and the data structures that keep around a million capturable stars cheap.

## Modules

```
main.js ──► opening.js ──► builder.js   loadOpening: the opening's fields, built in a worker
        └─► game.js ──┬─► config.js        constants (imported by most modules)
                      ├─► universe.js      planUniverse(random) → the opening, as plain data
                      ├─► cosmos.js ──► names.js   cellAt, cellsNear: the universe past it, as plain data
                      ├─► stream.js ──► builder.js (a worker running cosmos.js and fields.js)   createStreamer
                      ├─► fields.js ──► grid.js (buildGrid)
                      ├─► grid.js          queryGrid
                      ├─► holes.js         createHole, dangerRadius, warpToward, …
                      ├─► disk.js          createDisk
                      ├─► jets.js          createJets
                      ├─► capture.js ──► grid.js, holes.js   createCapture (stars into disks, the warpers)
                      ├─► rivals.js ──► holes.js   createRivals (the rival AI: feed, travel, hunt, flee)
                      ├─► compass.js ──► holes.js   createCompass (where to feed next, and hunger)
                      ├─► map.js           createMap (the map on the look key held longer, and the camera reset)
                      ├─► post.js ──► shaders.js   createPost (the composer: lens pass, bloom, output)
                      ├─► shaders.js       GLSL strings
                      ├─► settings.js ──► settings.css   createSettings (the tabbed gear menu), localStorage helpers
                      ├─► graphics.js ──► pacer.js   createGraphics (the Video tab: presets, frame cap, pixel ratio, bloom, full screen)
                      ├─► pointer.js       createPointer (mouse and touch steering, in three touch modes)
                      ├─► haptics.js       createHaptics (phone vibration), pulseOf
                      ├─► wake.js          createWakeLock (the screen kept awake while you play)
                      ├─► install.js       createInstall (the Game tab's Install button)
                      ├─► audio.js         createAudio (synthesised music, ambience, effects)
                      ├─► hud.js ──► hud.css
                      ├─► hints.js ──► hints.css   createHints (control lessons, the look key's, slowed moments)
                      ├─► save.js          createSaves (the last checkpoint in IndexedDB), fits
                      ├─► profile.js       createProfiler (with ?profile in a playtest build)
                      └─► utils.js         mulberry32, seedOf, createStarfield, disposeObject
```

- **`main.js`** is the host. It creates the `WebGLRenderer`, the `PerspectiveCamera` (60° fov, near 0.1 and far 5000 to start, which the game scales as you grow; see [The frame](#the-frame)) and `OrbitControls` with damping. It waits for `loadOpening()` (see [Startup](#startup)), calls `createGame()` with the result and runs the loop, clamping each frame's delta to 0–0.1 s: a backgrounded tab doesn't jump forward, and the first frame, whose timestamp can come before the start time, doesn't run backward. With the Video tab's frame cap on (`game.frameTime`, `FRAME_CAP` in `config.js`), it skips the screen's frames that come before the next one is due, so it averages 30 a second on any refresh rate (every other frame at 60 Hz), and measures delta from the last frame drawn. In a playtest build (development, or a pull request's preview) it puts `{ renderer, camera, scene, debug, profile }` on `window.blackHole` for poking at from the console. `debug` is for the smoke test (see [Checkpoints](#checkpoints)) and for trying things by hand (`debug.feed(share)` puts a rival `share` of your mass inside your reach, to feel a merger's kick; `debug.kickToward()` sets up the kick a checkpoint must wait out, putting you 9 danger radii from the nearest core 1.3 to 2 times your mass, feeding you a rival and aiming the kick at the core; `debug.speed()` reads your speed in shadow radii per second, and `debug.spin(value)` sets your spin and reads it back, to see the shadow change), and `profile` for [Profiling](#profiling).
- **`game.js`** holds `createGame({ renderer, camera, controls })`, a closure that owns the game's state: the black holes and their slots, the stats, checkpoints and input. It returns `{ scene, update, render, dispose, frameTime }`, and `debug` in development. Movement and swallowing, the rings, the camera, checkpoints and the frame's order live in it, because they share that state.
- **Systems in their own modules.** Self-contained systems are factories that take what they need from `createGame()`, the way the disk and jet pools do, and keep only their own state:
  - `rivals.js`: `createRivals({ player, holes, eachGalaxy })` is the rival AI. `think(rival, delta)` picks a rival's mode and sets its thrust, `mind(galaxy)` makes a new rival's `ai`, and `hunting()` says whether any is hunting you. A rival's state is its `ai`, which the checkpoint keeps, so the factory has none of its own beyond a scratch vector.
  - `compass.js`: `createCompass({ player, eachGalaxy })` keeps the compass's target and your hunger. `update(frameDelta)` chooses the target now and then, `digest(delta)` counts hunger after feeding, and `shown()` and `starving` are for the HUD.
  - `capture.js`: `createCapture({ fields, disk })` takes this frame's warpers (`capture.warpers`, which the field shader's `uWarps` are written from) and moves the stars in their reach into the disk.
  - `map.js`: `createMap({ camera, controls, drawSize, eachGalaxy, holes, player, ring })` is the map, on the look key held longer (see [The map](#the-map-mapjs)).
  - `post.js`: `createPost({ renderer, scene, camera, drawSize })` owns the composer, the lens pass and bloom. `fit(ratio)` follows the renderer, `setPreset()` and `setBloom()` are the Video tab's, `drawLenses(holes, player)` writes the frame's lenses, and `compile()` compiles the scene's shaders at load.

  `eachGalaxy(visit)`, in `game.js`, visits every galaxy record: the opening's, then the streamer's. New systems as big as these (companions, the eras) belong in modules of their own too, rather than in the closure.
- Every other module is a factory or a set of pure helpers with no game state of its own. The factories keep only the state of what they make: the disk and jet pools, and the streamer's records of the cells around you (see [The endless universe](#the-endless-universe)).

## World layout

The game is effectively 2D. Physics runs on the **x/z plane** (y = 0, "the galactic plane"). Positions, velocities and distances all ignore y. Stars and disks have a little vertical thickness, which is only visual.

There are three kinds of object:

| Object | Moves? | Made by | Drawn as |
|--------|--------|---------|----------|
| **Fields**: the opening's 16 galaxies, 7 nebulae and 1 set of loose stars; past it, each cell's structure, maybe a nebula, and its loose stars | Galaxies rotate in place | `fields.js` | One `THREE.Points` each, sharing one shader, each with its own material so it can fade |
| **Black holes**: 1 player; the opening's 7 rivals, and up to 7 at a time past it; 16 cores, plus one per cell built | Player and rivals roam; cores are fixed | `holes.js` | Nothing directly. The lens pass draws them, with a photon ring tinted by which side of you they're on, plus a flat ring quad near you (see [Rings](#rings-ringfragmentshader)) |
| **Particles in flight**: accretion disks and jets | Simulated on the CPU | `disk.js`, `jets.js` | One `THREE.Points` each, for all black holes combined |

Every black hole has a **slot** (see [Hole slots](#hole-slots)), stored on it as `hole.index`, and disk particles refer to their black hole by slot. `holes` lists every black hole with a slot, the player first, so it wins ties over stars. `roamers` is the player and the rivals. Black holes come and go: rivals as they're swallowed or let go, cores as the cells around you are built and dropped.

## Startup

`index.html` shows a loading screen (inline styles, so it's there before the script arrives), and `main.js` keeps it until the first frame has been drawn, then fades it out.

1. `loadOpening()` (`opening.js`) asks a worker (`builder.js`, the cells' builder, in a worker of its own) for the opening's fields. There, `buildOpening()` (`fields.js`) takes a seeded stream, `mulberry32(UNIVERSE_SEED)`, plans the opening with `planUniverse(random)` and then builds the particles of every field and its spatial grid with `buildOpeningParts(plan, random)` **from the same stream**, and hands the arrays back. That's about 2 s of work with the CPU throttled 4×, so on the main thread it would freeze the page. Meanwhile `loadOpening()` makes its own copy of the plan, which is quick and the same, since it starts the same stream. If the worker can't start or fails, `buildOpening()` runs on the main thread instead.
2. `planUniverse()` lays out the opening as plain objects: the main path, side trips, nebulae, start point and rival spawns.
3. `createGame()` turns the parts into fields with `fieldsOf()`, each with its own material, as it does for cells. These fields stay for good. Without `opening`, it builds them itself with `buildOpening()`.
4. The player and the opening's cores take the first slots. The disk pool, the jet pool, the streamer (which starts its worker), the post-processing chain, the HUD and the hints are created.
5. `reset()` puts everything at its starting state. For the opening it rebuilds nothing: it only refills the alive flags, restores the holes and clears the pools. It makes the opening's rivals afresh, clears the streamer, and has it open the cells around you, of which there are none at the start. Retrying from a checkpoint works much the same way (see [Checkpoints](#checkpoints)).
6. `renderer.compile()` compiles every shader in the scene, hidden objects included, with the composer's buffer bound (the scene is drawn into that, not the screen, and three.js builds different shaders for each). Otherwise the rings' shader would compile the first time a ring shows, just as a black hole comes near, and on a phone that stalls the frame. Black holes added later share it, so nothing compiles during play.

Because the plan and the fields share one random stream, any change that consumes a different number of random values in `planUniverse` changes all of the opening's galaxy geometry after it. `test/opening.test.js` checks that the plan made alone matches the worker's, and that the fields come out the same each time. The cells past the opening don't use that stream: each has streams of its own (see [The endless universe](#the-endless-universe)). Rival timers and jets use `Math.random()`, so runs differ slightly even though the universe is fixed.

## The endless universe

Past the opening, the universe is made on demand by three modules. `cosmos.js` says what's where, `stream.js` makes it real around you, and `builder.js` builds the particles off the main thread.

- **Rings of cells (`cosmos.js`).** Ring *n*, from `COSMOS.firstRing` (7) on, starts `COSMOS.span` (5) × `radiusOf(n)` from the centre and ends `TIER_GROWTH` times further out. Each ring is 1.6× bigger than the last, and each holds the same `COSMOS.sectors` (7) cells, turned by a twist of its own. A cell holds one structure of tier *n*, or up to `COSMOS.shrink` (0.6) tiers smaller, kept clear of the cell's edges, so nothing overlaps. Ring 7 starts at 537, past the opening's edge at 464.
  - Cells grow with you, so the number near you is the same at every size.
  - Progress needs no guided path: every ring offers seven structures of about your tier, just outward from where you are.
- **Cells are pure data.** `cellAt(ring, sector)` seeds `mulberry32(seedOf(UNIVERSE_SEED, ring, sector))` and returns, memoised, everything about the cell:
  - position, size, band and shape
  - colors and shape parameters
  - its core's name and mass
  - maybe a rival and a nebula

  Whether a cell has a rival is decided on a stream of its own (`seedOf(…, 1)`), so rivals can be counted in ring order to name them. Each cell's particles come from another (`seedOf(…, 2)`), so changing a shape never moves anything. `cellsNear(x, z, reach, minTier)` lists the cells whose structure comes within `reach`.
- **Bands and names (`names.js`).** `BANDS` in `config.js` says what each ring holds: giant galaxies (spiral or elliptical) from ring 7, galaxy groups from 12, clusters from 14, superclusters from 17 and great walls from 20. From ring 28 on, the walls are "beyond the observable universe".
  - Each band has a list of real names, dealt to its cells in a seeded shuffle, so real names turn up all through the band.
  - Cells past the end of a list, and every cell from ring 28, get a catalogue-style designation built from their position: `SDSS J…` for galaxies, `MCXC J…` for groups and clusters, `SCl J…` for superclusters, `LSS J…` for walls. Right ascension comes from the cell's direction around the centre, declination from its own seed.
  - Cores take their black hole's proper name where it has one (M87\*, NGC 4889\*, the Great Attractor), otherwise "the *name* core".
  - Rivals are named for real quasars, then `QSO J…`.
- **The streamer (`stream.js`).** `createStreamer()` keeps a **record** for every cell near you: `{ key, cell, name, x, z, radius, tier, core, field, fields, dropped }`. Records have the same `{ x, z, radius, field, core }` as the opening's galaxies, so the rival AI treats both alike. Four times a second the streamer works out which cells it wants: those whose structure is within `STREAM.build` (10) of your galaxy radii (`radiusOf` your tier), and no more than `STREAM.fade[0]` (3.5) tiers below you.
  - If the worker can't start, or fails (`onerror`), cells are built on the main thread instead, one a frame, including any the worker was still building. Each is a dropped frame, but nothing goes without its stars.
  - A wanted cell gets a record **at once**. `onBuild` makes its core, and its rival the first time round if fewer than 7 rivals are about. Then the cell goes to the worker. Its fields arrive a few frames later (about 20 ms of work each, which would stall a frame on the main thread), and up to two a frame go into the scene. So a core never turns up late, on top of you.
  - A record is **dropped** once its structure is beyond `STREAM.drop` (14) galaxy radii, or 0.3 tiers further below you than it was wanted, so it doesn't flicker in and out. Its fields are removed and disposed, and `onDrop` frees its core's slot. If the worker answers for a record that's been dropped meanwhile, the answer is thrown away.
- **Deltas.** What you changed in a cell lives on after it's dropped, keyed by cell. Each field keeps its eaten stars as a bitset, with the count left. The core keeps its mass and spin (a rival falling into it changes both), or that it's gone. The cell keeps whether its rival has come out. A cell built again is as you left it. Galaxies' angles aren't kept: a cell's fields start at `spinRate × game time`.
- **Fading.** Every field, the opening's included, fades as you outgrow it. Its own material's `uFade` goes from 1 at `STREAM.fade[1]` (2.5) tiers below you to 0 at `fade[0]` (3.5), and at 0 it's hidden and can't be captured from.
  - The opening's fields are hidden, never dropped, so `reset()` still rebuilds nothing. Its loose stars fade with its biggest galaxy, IC 1101.
  - "Your tier" comes from your shadow, which eases, so fading is smooth.
- **Rivals let go.** A rival that isn't hunting is removed once it's outgrown (more than 2.5 tiers below you) and beyond 32 of your reach radii, or once it's more than `STREAM.drop` galaxy radii away. That frees room for new ones. The opening's rivals go this way soon after you leave it.

## The frame

`update(elapsed, realDelta)` first follows the renderer's size and pixel ratio (`fitToRenderer()`: the composer, every `uSize` and the rings' `uWidth`), and counts a held R toward a retry. Then it scales the host's delta: `frameDelta` is 0 while paused (P, Esc, the page hidden, or the settings menu open) and `realDelta` otherwise, and `delta = frameDelta · timeScale`. The time scale is 1 except while a hint or the map slows the game down (see [Hints](#hints-hintsjs) and [The map](#the-map-mapjs)); the two multiply. Steps 1–12 run on that scaled game time; the hints get `frameDelta` (so they wait while paused) and the audio the real delta, with a time scale of 0 while paused, which muffles it. Then it runs these steps in order:

1. **Sizes.** Each shadow eases toward `shadowOf(mass)`. A falling hole's drawn size shrinks with the square root of how far it has fallen.
2. **Steer.** Turns input into thrust for the player. Held keys win, and they push relative to the camera's flattened forward direction. Otherwise `pointer.steer()` supplies a push of length 0–1. With a mouse, it aims at the point on the galactic plane under the cursor, which it finds by raycasting. With touch, it depends on the touch mode: the joystick's offset or the phone's tilt is mapped onto the same camera axes as the keys, or the black hole aims at the point under the finger, as it does for the cursor. See [Pointer input](#pointer-input-pointerjs).
3. **Think.** Each live rival picks a mode and sets its thrust (see [gameplay.md](gameplay.md#rivals)).
4. **Move.** Each live roamer integrates thrust, drag and the gravity of every other live hole in **4 substeps**, so close passes stay accurate. Shadow crossings and reach captures are checked inside each substep and start a `fall()`.
5. **Sink.** Falling holes ride along with their eater, spiral in, and are `swallow()`ed at 0.6 of its shadow. `swallow()` plays the merger (`merge()`) and, unless the eater is a core, kicks it (`kick()`): `kickSpeed()` of its new shadow radii per second added to its velocity, in a random direction (`Math.random()`, like the rivals' timers). Anything still falling into it rides along with the kick, and its disk follows, since disk particles move relative to their hole. Rivals swallowed this frame then give up their slots, unless you're gone: the camera follows whatever ate you, which might be one of them.
6. **Stream.** `streamer.update()` keeps the cells around you (or whatever swallowed you) up to date and puts newly built fields into the scene, and rivals left behind are let go (see [The endless universe](#the-endless-universe)).
7. **Rotate and fade fields.** Each galaxy's angle advances by its spin rate, and each field's fade follows your tier. While you're alive, a new band, or a galaxy you've just entered for the first time this run, puts its name on screen (see [HUD](#hud-hudjs)). Every `COMPASS.every` real seconds, or at once if its record was dropped, `compass.update()` picks where the compass points (see [HUD](#hud-hudjs)).
8. **Capture.** `capture.update()` builds the list of *warpers*: live roamers, at most `MAX_WARPS`. For each one, it queries the grid of every nearby field that hasn't faded out, and moves stars within reach into the disk. A star goes in worth `starWorth()` to the hole that took it: its mass, capped by the field's `share` × `STAR_CAP` × the hole's mass, so stars from far bigger galaxies give no more than ones its size. The disk carries that worth until the star crosses the shadow, so a checkpoint keeps it.
9. **Disk update.** First every hole's `allowance` refills by `FULL_FEED` × its mass × Δt, up to `EDDINGTON.store` seconds' worth: the Eddington limit. Then `disk.update(delta, slots, capture.warpers)` advances every disk particle and absorbs those inside their hole's shadow while its allowance is above 0, taking each one's mass off it; past that it blows them out as a wind (see [Disk pool](#disk-pool-diskjs)). It returns the absorbed mass and count per slot, and the mass blown out. Each hole's gain is the matter absorbed times `spinWorth(spin)`, and rivals' is multiplied by `RIVAL_APPETITE` too; the matter spins it up (`spinUp()` in `holes.js`, by the matter as a share of its mass). The smoothed gain drives `appetite` and the jets, and the smoothed mass blown out (as a share of `FULL_FEED` × mass) is `outflow`, which drives the hiss. Then the player loses `DRAIN` of its mass per second, plus `BOOST_COST` if `steer()` flagged it as boosting, which `spendSpin()` takes out of its spin's energy first and its mass only once the spin has run out.
10. **Sides, rings, win check and checkpoint.** Recomputes who outweighs you and the vignette strength, checks for victory (outweighing `UNIVERSE_MASS`), and saves a checkpoint if one is waiting and it's safe (see [Checkpoints](#checkpoints)). For each black hole it:
   - eases `hole.tint` toward its photon ring color (`TINTS`, blended by `sideOf(hole.mass, player.mass)`; all neutral once you're not alive), in real time
   - places its ring near you: solid at its danger radius if it outweighs you, dashed at `RINGS.prey` shadow radii if not, never under `RINGS.minPixels` on screen (measured with last frame's camera). Its color is blended from `RINGS` by `sideOf()` too, red through violet to blue (`sideColor()`)
   - notices when it changes sides within ring range. Its `flash` goes to 1 and fades over `SIDE_CHANGE.flash` real seconds, brightening and swelling the ring, and `audio.sideChange()` and `haptics.sideChange()` play once per frame at most. `hole.cuedAt` keeps it quiet for `SIDE_CHANGE.cooldown` seconds of game time.

   While a hint is explaining a black hole (`hints.focus`, from last frame), its ring pulses, with a pale ring at your reach as well for a lighter one.
11. **Camera.** Tells the map whether the look key is held as the HUD sees it (Tab in `KEYS.look`, or `pointer.looking`) and whether you're alive (`map.update()`). Then it follows the player, or whatever swallowed it, and smoothly scales the orbit offset as you grow. This keeps the user's chosen orbit angle and zoom, unless the map has the camera: `map.steer()` then moves the offset toward the map's view, or back to the view you had, or to the default one after a double tap. `minDistance` and `maxDistance` are set each frame to 2.5× and `CAMERA_FARTHEST` (40) × your reach, or out to `MAP.distance` while the map has the camera, since OrbitControls would otherwise clamp it.
    - The clip planes grow with you: near is 0.25× your reach, and far is 600× it (at least 5000). They're only updated when either changes by more than 1%.
    - The backdrop starfield is moved to the camera so it reads as infinitely far away. It's scaled with your reach, its points with it, so it stays between the clip planes.
12. **Uniforms.** Writes the warpers into `uWarps` and the on-screen black holes into the lens pass's `uLenses`, with their tints in `uTints` and their spins in `uSpins`. If there are more than `MAX_LENSES`, it keeps the biggest on screen. `uTime` is `elapsed` minus the time slow motion has cost, so the stars twinkle on game time.
13. **HUD, hints, audio and the phone.** Updates the mass readout, the feeding meter, the edge arrows and their labels, the compass and the vignette. The HUD is also told whether you're starving (`hunger`, the game seconds your appetite has stayed under `COMPASS.hungry`, has reached `COMPASS.starve`; it's counted in step 9 and starts again once your appetite tops `COMPASS.fed`) and whether the look key is held. `map.label()` names what's in view on the map and rings the compass's target. `hints.update()` advances the lessons and any slowed moment and returns the time scale for the next frame, which is multiplied by the map's (`map.timeScale`). The hints are given the map, whose `moving` says when it's turning the camera (that doesn't count as you looking around) and whose `open` and `resetting` say you've used the look key, along with whether the compass is up because you're starving and the camera's distance in reach radii, for the look key's lessons. Then the audio layers get the danger, your feeding rate, speed and mass, the stars you absorbed this frame, and the time scale. See [Audio](#audio-audiojs). Last, the haptics get `frameDelta` and the danger, for the pulse, and the wake lock is held while you're alive and not paused (see [On phones](#on-phones-hapticsjs-wakejs-installjs-the-manifest)).

`render(delta)` then calls `composer.render()`.

With `?profile`, each of these steps is timed (see [Profiling](#profiling)).

## Rendering pipeline

The scene is drawn through this chain, which `post.js` builds and owns:

```
RenderPass ──► lens ShaderPass ──► UnrealBloomPass ──► OutputPass
 (scene)       (bend, shadows,      (strength 0.75,      (color-space
               photon rings)         radius 0.4,          conversion)
                                     threshold 0.55)
```

### Star fields (`fieldVertexShader`)

- These are static geometry. Only the `Points` object's `rotation.y` changes.
- Each field has its own `ShaderMaterial`. They all share the `uSize`, `uTime`, `uWarps`, `uWarpCount` and `uDensity` uniform objects, so three.js compiles one program for all of them. A field's own `uFade` dims it as you outgrow it.
- **Drawing fewer stars.** `uDensity` is the share of stars drawn, from the Video tab's preset (`stars` in `QUALITY`): 1 on High. Below 1, a star is drawn only if a hash of its index in the field (`gl_VertexID`) falls under it, so the same stars are drawn every frame, and those are brightened by `1 / uDensity` so the field gives as much light overall. The rest are moved outside the clip volume like captured stars. Only drawing changes: the stars are all still there to capture, and star counts, the seeded streams and saves are untouched. The gas puffs are drawn by the same shader, so they thin out too, a little patchily.
- **Captured stars** are hidden by a per-particle `aAlive` float (a normalized `Uint8Array` was tried, and drew no stars at all). The shader moves dead points outside the clip volume. Only the changed index range (`dirtyMin…dirtyMax`) is uploaded each frame, through `BufferAttribute.addUpdateRange()`. A field with nothing left is hidden.
- **Gravity warp.** Within 2.2× reach of up to 8 roaming holes, stars are drawn pulled in, twisted and flattened. `warpToward()` in `holes.js` is the **exact CPU mirror** of this shader code, so a captured star starts its orbit precisely where it was drawn. If you change the warp in one place, change it in the other.
- Points below one pixel are drawn one pixel wide and dimmed instead, which stops them flickering.

### Accretion disks (`diskVertexShader`)

- Positions are world-space and come from the CPU. `aSlot` (the `owners` bytes) says which black hole each particle orbits, and the shader looks up its centre and shadow radius in `uHoles`, a uniform `vec4` for each of the `MAX_HOLES` slots that `disk.update()` fills from `slots` every frame. So a single draw call can shade every disk.
- **Heat:** the particle's own color shifts through orange and white to blue-white as it nears the shadow.
- **Tidal disruption:** `aTorn` is when the particle was torn apart, on the disk's clock (`uTime`, game seconds), or −1 while it's whole. From then on it flares (brighter and bluer, fading over `TIDE.fade`) and is drawn as a stream along the way it moves relative to its hole (`aMotion`, or the orbit's direction before its first step), shortening to a dot between the hole's reach and `TIDE.fadeOut` times it: the shader projects the two ends of a line as long as `TIDE.arc` radians of an orbit to the screen, makes the point sprite big enough to hold the line between them (at most `uMost` pixels, with `uScreen` the drawing buffer's size, both written by `fitToRenderer()`), and dims it by how much longer than a dot it is. `diskFragmentShader` draws the line, tapering toward its ends; with no stream it's the same soft dot as `starFragmentShader`. A particle in the wind has no stream, and one settling back grows it back.
- **Doppler beaming:** each particle's orbital speed is `BEAMING.speed` of light at the shadow's edge, falling off as r^−0.5. From that and the direction to the camera the shader works out the Doppler factor *D* = √(1 − β²) / (1 − β cos θ), brightens the particle by *D*³ (capped at `BEAMING.most`) and shifts its color toward blue where *D* > 1 and red where *D* < 1. The orbit's direction, (z, 0, −x) from the hole, has to match the way `disk.update()` turns it.

### Lensing (`lensFragmentShader`)

- Up to 32 black holes (`MAX_LENSES`) per frame, or fewer on a lighter preset (`lenses` in `QUALITY`: 16 on Medium, 8 on Low). Each is projected to screen space on the CPU (`drawLenses()` in `post.js`). It's skipped if its shadow is under 0.4 px, or if it's off screen by more than its deflection reach. If more are left than the cap, the biggest on screen are drawn. The shader's loop stops at `uLensCount`, so a lower cap costs less per pixel.
- For each lens, the shader:
  - applies the **point-lens equation**, so light at distance *d* comes from *d − E²/d*, with *E* = 1.3 × shadow. This wraps the background into an Einstein ring.
  - fades the deflection out between 6× and 14× *E*
  - blacks out the shadow
  - adds a photon ring whose brightness follows `appetite`, in the hole's color from `uTints`: red through violet to blue by how its mass compares with yours, warm for you.
  - draws **spin**. `drawLenses()` works out, for each hole, which way on screen the side of it turning toward the camera lies (the point a shadow radius out along (−h<sub>z</sub>, h<sub>x</sub>), h being the level direction to the camera, which is where a disk turned the way `disk.update()` turns it comes toward you), and its spin as seen: `spin` times the sine of the angle between its axis (y) and the camera, so none from straight above. That's `uSpins` (xy the way, z the spin). The shader cuts the shadow flat on that side, `SPIN.flatten` × spin of its radius in, shifts the round part `SPIN.shift` × spin the other way, and draws the ring and its glow around that shape, 1 ± `SPIN.beam` × spin as bright toward and away from that side. The shape is measured as a distance from the middle of a round shadow (the larger of the shifted circle's and the cut's), so a hole that doesn't spin is drawn exactly as before. The deflection stays round, and neither the warp nor `warpToward()` knows about spin.
- **Ripples.** Each merger (`merge()` in `game.js`, called from `swallow()`) hands `post.ripple()` where it happened, the merged hole's shadow radius and its strength (`mergerStrength()` times `heardFrom()`, both in `config.js`). `post.js` keeps up to `MAX_RIPPLES`, ages them by the frame's game-time delta in `drawLenses()`, and projects each to `uRipples` (its center, its front's radius and its width as fractions of screen height, from its size in the world at its depth) and `uBends` (how far it bends the image at most). The shader adds a radial push, sin(4x)·e^(−x²) with x the distance from the front in widths, to the same deflection as the lenses, and a faint sheen on its crests. They're screen space only: the warp and `warpToward()` don't see them. Under reduced motion `merge()` doesn't add one. A retry clears them.
- UVs that bend off screen are mirrored back rather than clamped, which avoids smeared edges.

### Rings (`ringFragmentShader`)

- Every slot but yours has a ring mesh, made the first time the slot is used, plus one more for your reach during a hint. They share one quad lying on the galactic plane (±1.3, so a ring of radius 1 fits with room for its stroke), and each has its own `ShaderMaterial`, so its color, opacity and dashes are uniforms.
- The stroke is at least `uWidth` pixels thick (`RINGS.width` × the pixel ratio), using `fwidth()` of the distance from the centre, or 3% of the radius when that's thicker. So a ring stays crisp seen edge-on or from far away.
- `uDashes` > 0 cuts it into that many dashes (`RINGS.dashes`), which is how prey rings differ from danger rings without relying on color.
- The CPU keeps the radius on screen at least `RINGS.minPixels`: `leastRingRadius()` turns that into world units at the hole's depth.

## Data structures

### Spatial grid (`grid.js`)

- Each field gets a square grid over its **local** x/z, built once with a counting sort. Cell *c* holds `items[start[c]] … items[start[c+1] − 1]`. There are about four particles per cell, and grids range from 8×8 to 128×128.
- Rotating galaxies don't need a rebuilt grid. The query transforms the black hole's position *into* the field's local frame instead.
- `queryGrid` walks **square rings of cells outward** from the hole, so the nearest stars are captured first. It stops as soon as the visitor returns `false`, which is how the per-frame capture budget is enforced. Rings that miss the grid entirely are skipped.

### Disk pool (`disk.js`)

- One pool of `DISK_CAPACITY` (32,768) particles is shared by every black hole. The arrays are stored per attribute, and each particle carries an `owners[i]` slot.
- Live particles are **kept packed** at the front. Absorbing one swaps the last particle into its slot. Only `[0, count)` is drawn (`setDrawRange`) and uploaded (`addUpdateRange`). Only positions are uploaded every frame; colors, scales and slots (`aSlot`) only when particles have been added, removed, loaded or handed to another black hole. The loop uses `Math.sqrt` rather than `Math.hypot` and `**`, which are several times slower in V8.
- Orbits are applied as an **exact rotation** of `ORBIT_SPEED · (S/r)^1.5 · Δt` plus inflow, so tight orbits don't drift outward the way Euler steps would. A newly captured star keeps the difference between its own velocity and the flow as a drift, which decays at `SETTLE`. That way it eases into orbit instead of snapping.
- When a hole is swallowed, `transfer(from, to)` reassigns its particles to the eater. When a slot is freed, `release(slot)` drops whatever particles still name it.
- **The Eddington wind.** A particle that reaches a shadow whose hole has spent its `allowance` isn't absorbed: `blowOut()` puts it back on the shadow's edge and flings it outward at about `EDDINGTON.speed` shadow radii per second (± `spread`), still turning with the disk, a little up or down (`lift`), plus the hole's own velocity. For `EDDINGTON.life` seconds (`winds[i]`, its clock) it flies free in world space rather than being carried along with its hole, slowed by `EDDINGTON.drag`. In that time any other warper whose reach it enters takes it (`join()` sets its owner and its drift from the new flow, as `add()` does for a captured star). Otherwise it falls back into its own hole's disk where it is, so the mass still arrives, only later. Either way it then *settles*: its clock runs from −`EDDINGTON.settle` up to 0, and meanwhile it falls at only part of the disk's inflow and turns faster than the disk there (`settling()`, `swirlOf()`), with its drift fading slower too, so it spirals in rather than dropping straight down. The clocks are the `aWind` attribute, uploaded only while some particle is in the wind or settling (and once after). The shader draws a particle in the wind as a pale gust fading with its clock, and a settling one as that faded gust turning back into disk matter, so it never pops from one to the other.
- **Tidal disruption.** Every frame `update()` works out each slot's tidal radius (`tidalRadius(mass, spin)` shadow radii) and stamps any whole particle inside it with the disk's clock (`tides[i]`, the `aTorn` attribute, uploaded only in frames where some star was torn or particles changed). `add()` starts each star whole, so one caught inside the tidal radius is torn on the next frame. `save()` keeps the stamps with the clock, and `load()` puts the clock back too, so a checkpoint round-trips exactly. Each step also records how a particle in a disk moved relative to its hole (`motions`, the `aMotion` attribute, uploaded while any torn star is in a disk), so its stream follows it: matter settling back from the wind isn't orbiting yet. It's only for drawing, so it isn't saved.
- `load(saved, remap)` puts a checkpoint's particles back, moving each to the slot its black hole has now (`remap`) and dropping those whose black hole is gone.
- `owners` is a `Uint8Array`, so there can be at most 256 slots. `MAX_HOLES` is 128.

### Hole slots

- `slots[MAX_HOLES]` maps each slot to its black hole.
- `addHole()` gives a black hole the lowest free slot and that slot's ring, and adds it to `holes` (and to `roamers` if it roams).
- `removeHole()` first lets go of anything still falling into the hole: it goes back to `alive` with no eater and carries on as it was. Then it releases the slot's disk particles, frees the slot, hides the ring, and marks the hole object `gone`, so anything still holding it (a hint's moment, say) sees it gone. Slots are reused; hole objects never are.
- Each black hole has a lasting `key`: `player`, `rival:<name>`, `core:opening:<i>`, `core:cell:<ring>:<sector>` or `rival:cell:<ring>:<sector>`. Checkpoints keep black holes by key, since their slots can change.
- The opening's cores are permanent. A cell's core comes and goes with its record. Once swallowed, it stays in its slot until the cell is dropped, and isn't made again. Rivals are made afresh on every reset and restore.

### Jet pool (`jets.js`)

- A ring buffer of `JET_CAPACITY` (4,096) particles. New particles overwrite the oldest. Every particle lives as long, so they die in the order they were made, and the live ones are one stretch before `next` (wrapping around). Only that stretch is simulated and uploaded.
- Each roaming hole emits up to 600 particles per second, scaled by `appetite` and split between both poles. Each particle lives `JET_LIFE` (0.8 s). A spinning hole's are shot faster, so they reach further, by 1 + `SPIN.jets` × spin², and drawn wider by the square root of that; the count doesn't change, so spin costs the pool nothing.

## Performance budget

| Thing | Count |
|-------|------:|
| Capturable stars in the opening (galaxies + nebulae + loose) | 618,183 |
| Capturable stars per cell past it | 24,000 in its structure (`COSMOS.stars`), 2,400 in a nebula if it has one, about 5,000 loose |
| Cells built at once | about 13 at tier 8 and 21 at tier 15: 1–1.5 million particles in all, the opening's included (most of it faded and hidden by then) |
| Disk particles (max) | 32,768 |
| Jet particles (max) | 4,096 |
| Backdrop stars | 3,000 |
| Draw calls for the scene | 1 per visible field in view, + disk, jets and backdrop, + 1 per visible ring (rings around black holes near you, and the reach ring during a hint) |
| Full-screen passes | lens, bloom (five mip levels, or four at half size on Low), output |

- **CPU cost** is dominated by `disk.update()`, which is O(live disk particles), and by capture queries, which only touch cells near each roamer. Gravity is O(roamers × holes), about 8 × 50 past the opening.
- **Building cells** takes about 20 ms each (generating the particles and their grid), so the worker does it. The main thread only wraps the arrays it hands back in geometry, two cells a frame at most. Flying through new cells at tier 8 kept frames under 14 ms (p99) on a 144 Hz display. In development the worker loads three.js unbundled, so the first cells take a few seconds to arrive; in a build they arrive within a fraction of a second.
- **Memory** is about 100 MB of JS heap at tier 15. Saving a checkpoint takes about 6 ms.
- **Fields are frustum-culled** as whole `Points` objects, so only fields in view cost vertex work, and faded fields are hidden. The four giants past Andromeda are capped at 60,000 stars each (`MAX_GALAXY_STARS` in `universe.js`), and each cell's structure has 24,000. Their stars are drawn bigger to match, so they look about as full without the load.
- **GPU cost** is dominated by fill rate: additive points, plus bloom and lensing at full resolution. The Video tab (`graphics.js`) has a preset, High, Medium or Low (`QUALITY` in `config.js`), that sets the share of stars drawn (see [Star fields](#star-fields-fieldvertexshader)), the bloom's size, the lens cap and the resolution. The resolution is the pixel ratio: up to 2 (Sharp), 1.5 (Balanced, 44% fewer pixels than 2) or 1 (Fast), and it can be changed apart from the preset. It's set again when the screen's density changes. On Low the bloom runs at half the draw size: `setSize()` on the `UnrealBloomPass` is wrapped to scale what the composer gives it, it blurs one mip fewer, and each mip takes the weight of the one a level wider, since at half size it's as wide on screen; the mip left out is tinted black, since the composite shader always reads all five. Bloom can also be turned off. A 30 fps cap halves the frames drawn, for battery and heat. There's no MSAA, since everything is drawn into the composer's buffers, which don't use it.
- **The first launch picks a preset.** Until you pick one, it starts on High (Medium on touch screens), and from `FIRST_LOOK.start` seconds in it times frames for `FIRST_LOOK.length` seconds without adapting the resolution. `stepsDown()` in `pacer.js` takes their median and steps down a preset if it's slower than 45 fps, or two if slower than 28 fps. The pick is stored (`quality-first`) and kept on later launches, until you pick a preset yourself (`quality`). The resolution goes with the preset picked, unless you'd picked a resolution yourself. It never steps up, since frame rates top out at the screen's, so there's no telling from them whether more would fit. With the frame cap on, frame times are halved before they're judged, here and in the resolution scaler (`pacer.reset(now, stretch)`), so a steady 30 counts as full speed.
- **Audio** runs on its own thread, and on a phone it breaks up as soon as that thread misses a deadline, which a busy frame makes more likely. So only the chosen feeding sound runs, every effect is disconnected once it's over, and phones get a bigger buffer (see [Audio](#audio-audiojs)). The live reverb's impulse is 3 s: at 4 s it was about a third of the graph's work, and cutting it saved about a fifth of the total, at the cost of a shorter tail. A mono reverb (`channelCount: 1`) measured slower in Chrome, not faster.
- **Main-thread stalls during play** used to come from one-off work, which now happens before you play. The audio's slow part is built while the page is idle, and the shaders are compiled at load (see [Startup](#startup)). With the CPU throttled 4×, the first key press now takes about 60 ms, down from 0.9 s, and finishing the music's render takes about 60 ms, down from 0.4 s.

### Profiling

In a playtest build, `?profile` in the address (`?profile&tier=10`, say) makes a profiler (`profile.js`) that times each step of the frame with `performance.now()` and keeps the last 4,096 frames that weren't paused. Without it there's no profiler, and the marks in `update()` (`profiler?.mark(…)`) do nothing. `blackHole.profile` in the console sums them up, a step to a row (`console.table(blackHole.profile)` reads best): the median, 95th and 99th percentiles in milliseconds, and `slow`, the step's share of the slowest 5% of frames. `blackHole.debug.profiler.reset()` starts again, after a warm-up say.

| Step | What it times |
|------|---------------|
| `start` | following the renderer's size (`fitToRenderer()`), the retry key, the pause status |
| `ai` | steps 1–5: sizes, steering, the rivals thinking, movement and gravity, sinking, letting go of swallowed rivals |
| `stream` | step 6: the streamer, and letting go of rivals left behind |
| `fields` | step 7: rotating and fading the fields, place names, choosing the compass |
| `capture` | step 8 |
| `disk` | step 9's disk update and feeding, the drain and the stats |
| `jets` | step 9's jets: emitting and moving them |
| `rings` | step 10 |
| `camera` | steps 11 and 12: the camera and the uniforms, lenses included |
| `hud` | the HUD |
| `map` | the map's names and its ring around the compass's target (`map.label()`); its camera is in `camera` |
| `hints` | the hints |
| `video` | the Video tab (`graphics.update()`): the first launch's look at the frame rate, or the resolution scaler, which resizes everything when it changes the pixel ratio |
| `audio` | the audio |
| `phone` | the haptics' danger pulse and the wake lock |
| `render` | `render()`: drawing, as far as the CPU sees it. The GPU's work mostly isn't in it |
| `total` | the whole frame, `update()` and `render()` |

`npm run smoke` plays each tier with `?profile` and prints this table for the 10 s it drives, with the Video tab's adapting off (drawn in software, every frame is slow, so it would keep resizing) and a preset picked: High, Medium and Low in turn, with the 30 fps cap on for Low. At each tier it also checks the star fields light the screen on every preset, and that a lighter preset keeps most of High's light. Those runs are in software WebGL, so `render` means little there, but the rest is the game's own JavaScript, timed for real. Chromium rounds `performance.now()` to 0.1 ms on a page that isn't cross-origin isolated, so small steps' medians read 0 or 0.1: compare their 95th percentiles and their share of the slow frames, or throttle the CPU (`Emulation.setCPUThrottlingRate` through a CDP session, see [How it was measured](improvements.md#how-it-was-measured)) to spread them out.

## HUD (`hud.js`)

- Plain DOM layered over the canvas, at z-index 5. The hints sit at 6 (their letterbox bars at 4, under the HUD), the end-of-game card at 11 and the settings gear at 12.
- It's kept minimal for immersion: a frameless mass readout with a thin feeding meter, the danger vignette and edge arrows, with the compass only once you're starving and the labels only on request. There's no intro panel. The only other things on screen during play are the hints, a line under the meter for a few seconds when a checkpoint is saved ("Checkpoint · Triangulum core"), and a name at the top of the screen when you get somewhere new. The checkpoint line starts with a small black hole drawn in CSS. While the save is being stored in IndexedDB, its ring is a spinning arc and the line says "Saving" with three pulsing dots, for at least 1.2 s so it can be read; once `saves.store()` settles, the ring closes and the line becomes the checkpoint's name, held 3 s, then fades (`note()` in `hud.js`, on real-time timers so it carries on while paused). Under reduced motion the ring and the dots keep still.
- **Place names** (`notePlace(text, scale)`) fade in and out at the top centre over 4.5 s: a galaxy or structure the first time you're inside it this run, or, set a little larger, a new band ("Galaxy clusters") the first time your mass reaches it. They queue, so two never talk over each other. Start over clears the queue.
- Edge arrows are drawn for the five nearest live black holes, and only while they're off screen. They move with `transform` only, so nothing is laid out per frame.
- **Labels** name the nearest off-screen heavier hole and the nearest off-screen lighter one (only those two, so five arrows don't fill the edges with text), and the compass's target, with how far it is in seconds at your unboosted top speed (`THRUST / DRAG` shadow radii per second), rounded to whole seconds, or whole minutes past one. Their text is only written when the thing named or the rounded time changes. Each sits a little in from its marker, clamped inside `.bh-labels`: the screen less the safe areas, 24 px at the sides and 72 px at the top, clear of the gear, the place name and the mass readout. That box is measured only on resize. A label hangs off its point toward the middle of the screen (translated by a percentage of its own size, from 0% at the left or top to −100% at the right or bottom), so it's never measured either. The compass is labelled first, and a later label whose point lands within a line of an earlier one steps a line toward the middle, so two markers side by side don't print over each other.
- **When labels show.** `update()` gets `look` (the look key is held) and `starving`. Each label shows while `look` is true, and on its own for `LABELS.flash` real seconds the first time it's offered something it hasn't named before: each label keeps a `WeakSet` of what it has met (holes, or galaxy records for the compass), and `offerLabel()` starts the flash when something is added. A rebuilt streamed record or a hole restored from a checkpoint is a new object, so it can be introduced again. The compass's label only shows beside a shown chevron, so a place is introduced when the chevron first points to it.
- **Fading.** The compass and the labels have the `.bh-fade` class: hidden, they're transparent and `visibility: hidden` (after the fade); `.show` brings them in, and both ways take 0.5 s of CSS transition. `fade()` toggles the class only when it changes. A fading element stops being moved, so it fades where it was. Only opacity changes, so reduced motion keeps the fade. The edge arrows still use `hidden`, as before.
- **The compass** is a warm double chevron 40 px in from the screen edge (the arrows sit at 18 px, and its target's core is at the galaxy's centre, so their arrow would otherwise cover it), toward the galaxy or structure most worth feeding in. `choose()` in `compass.js` picks it from the opening's galaxies and `streamer.records`, a little like `pickGalaxy()` picks a rival's: its field must have arrived and not faded out, with at least `COMPASS.left` of its stars left, and what it expects you to arrive weighing must be within `COMPASS.fit` of your mass. The score is the share left × how well it fits (1 at your size, ½ at 4× or ¼) × `radius / (distance + radius)`, and the current target's is multiplied by `COMPASS.stick`, so two close calls don't flicker. If you're inside a galaxy that qualifies, that's the target. The HUD gets it from `compass.shown()`, which is null while you aren't alive or are inside the target, and shows it only while you're starving or holding the look key, and its centre is off screen. `compass.update()` keeps choosing either way, so the target is ready the moment it shows. The target is derived from state, so it isn't in the checkpoint: `resume()` clears it (`compass.reset()`), and a dropped record is replaced the next frame. The five are found with a small insertion list, without sorting or copying `holes`, and the mass text, meter width and vignette opacity are only written when they change.
- A line in the middle of the screen (`setStatus(paused, hold, fingers, mass)`) says **Paused**, or **Retry** with a bar filling up while R is held.
- **Progress toward the universe** (`makeProgress()`): while paused, and on the end card (for your peak mass), a thin bar, 220 px wide on the pause screen, filled to `progressOf(mass).share` (`cosmos.js`: your tier over `massTier(UNIVERSE_MASS)`), with a 1 px mark at each of `SCALE_MARKS` (where each band inside the observable universe starts), the scale's name (`progressOf(mass).title`, `OPENING_TITLE` in the opening) under its left end and "The observable universe" under its right. It's hidden while R is held.
- Only the end card accepts pointer events, so you can orbit the camera behind it, and on touch screens (`pointer: coarse`) the mass readout, which is the look key there. Its hit area is padded out 12 px (with negative margins, so the text doesn't move). (The settings gear in the top-left corner belongs to `settings.js`.)
- The game-over card offers **Retry (R)** and **Start over** once you have a checkpoint, and **Try again (R)** before that. The victory card's **Keep drifting** hides it, and **Play again** starts over.
- Black holes are named in sentences by `called()`: "the Triangulum core", but "Sagittarius A\*" or "Sköll" (each hole's `article` says which).
- `formatMass()` names the scale, from million up to sextillion, then writes larger masses as a power of ten.
- `createHud()` also adds the settings menu's Game tab: **Retry**, with what it goes back to in small print, and **Start over**. Start over throws the checkpoint away, so its first press only turns it into "Press again to start over" for 4 s, or until the menu closes.

## The map (`map.js`)

Holding the look key past `MAP.hold` (0.4 s more than it takes to show the labels) opens the map. It's the real camera pulled up and out over the scene, not a 2D panel.

- **States.** `idle` (the camera is yours), `open` (heading for the map's view) and `back` (gliding to `home`). `update(realDelta, { look, down, alive })` counts how long `look` has been held, goes to `open` once that passes `MAP.hold` while you're alive, and to `back` once it's let go. `home` is the view you had (distance in reach radii, and polar angle), which `steer()` takes the first frame the map has the camera; opening the map again during a glide back keeps it.
- **The camera reset.** `press(down)` hears the look key go down and up from its own events, Tab's `keydown` and `keyup` in `game.js` and a touch landing on and lifting from the mass readout (`onLookPress` in `pointer.js`), timed with `performance.now()` rather than by frames, so two quick taps can't fall into one frame. A press shorter than `MAP.tap` is a tap; a second starting within `MAP.tap` of the first's end sets `home` to the default view (`CAMERA_DISTANCE`, `CAMERA_ELEVATION`) and starts a glide `back` there. A tap ends before the map could open, since `MAP.tap` is under `MAP.hold`. `depth`, 0–1, follows `open` linearly over `MAP.ease` real seconds, and the names' layer's opacity and the slow motion (`MAP.slow ** smoothstep(depth)`) follow it.
- **The camera.** `steer(offset, scale, realDelta)` works on the camera's offset from you in spherical coordinates, keeping its heading (azimuth): the distance eases toward `MAP.distance` reach radii in ratio (in log space, so it feels the same however far it has to go) and the height toward `MAP.elevation`, both at `MAP.rate` per second of real time, so it moves while paused. On the way `back`, it eases toward `home` the same way, and once it's within 1% it lands there exactly and goes `idle`. A drag or a zoom of your own during the glide back (OrbitControls' `start` event) hands the camera straight back. `farthest` raises `controls.maxDistance` while the map has the camera. The far plane (600 reach radii) and the cells built around you (100) are both beyond what the map shows from `MAP.distance`; `test/config.test.js` checks it.
- **Names.** `label(target)` runs after the camera has moved. It offers every galaxy record whose field has arrived and hasn't faded out, and every live rival, whose centre is on screen and whose radius is at least `MAP.least` pixels there (a rival counts as 40 shadow radii). The compass's target comes first, then rivals, then places by how big they look. Each is placed centred just above its point, kept whole on screen, and skipped if it would cover one already placed (widths are estimated from the text's length, so nothing is measured). Up to `MAP.names` are drawn from a pool of spans, written only when their text or look changes; each fades on its own (`map.css`). A place with under `COMPASS.left` of its stars left is dimmed; the target is in the compass's warm white between chevrons, and a rival is in its side's color.
- **The target's ring** is a mesh like the black holes' rings (`ringFragmentShader`), dashed in the compass's warm white, at the target galaxy's radius, fading with `depth`. `fitToRenderer()` keeps its width in pixels.
- **Checkpoints.** Nothing of the map is kept. `snapshot()` stores the camera's offset through `resting()`, which, while the map has the camera, is `home` on the same heading, so a retry never starts you out over the map. `resume()` calls `reset()`, which closes the map at once.

## Hints (`hints.js`)

The game starts with no introduction. `createHints({ controls, lookElement })` teaches it as you play, keeping its own DOM and progress the same way the HUD does. Progress survives a retry, a restart and a reload: how many control lessons are done (`black-hole:lessons` in localStorage), which of the look key's are learned (`black-hole:learned-map`, `black-hole:learned-reset`) and each moment seen (`black-hole:seen-heavier`, `black-hole:seen-lighter`). Start over keeps it too. Clearing the site's data teaches the game again.

- **Control lessons.** Drift, then boost, then look around, each a gesture that loops on a 4.4 s period (`LESSONS.period`, which `hints.js` sets as `hints.css`'s `--period`): fade in, play, fade out, pause. Each comes `LESSONS.wait` seconds after the one before it is done, and shows until you've done enough of it (`LESSONS` in `config.js`), or until it has shown for `LESSONS.loops` periods of play (4, about 18 s) without that. Then it gives up: it waits for a loop to fade out (82% of the way through, `FADED`; the pulse is at 0 from 80%) and drops its class with no flare, and the next lesson comes on. The pulse runs on in CSS while the game is paused, so where it is in its loop is read from `performance.now()` since it last started, while the time it has shown counts the game's frame delta. A lesson that gave up counts as done, so it never comes back. Use counts from the start whether or not its lesson is showing, so a lesson you've already done is skipped.
  - Drift counts seconds at full thrust (`|thrust| / (THRUST · S · boost)`), boost counts seconds of `player.boosting`, and look counts the radians the camera turns, read from `controls.getAzimuthalAngle()` and `getPolarAngle()`. Only you turn the camera: the game's follow moves it but keeps its angles.
  - Each lesson has a mouse-and-keyboard version and a touch version. `hints.css` picks one with a `(hover: none) and (pointer: coarse)` media query. With a mouse, drift draws a ghost cursor gliding away from the black hole at the screen's centre (the camera always targets you), over a W A S D cluster lighting in turn. With touch, look is two fingers swinging side to side, and drift and boost follow the touch mode, which `update()` is given as `touch` and keeps on the root as `data-touch`:

    | Touch mode | Drift | Boost |
    |------------|-------|-------|
    | joystick | A ghost fingertip opens the joystick ring and drags | The same, out past the ring, which lights up |
    | follow | A fingertip lands ahead of you and a dashed trail draws out to it | Tap, then touch again and hold, glowing |
    | tilt | A phone outline tips away, then to the right, with a marble rolling the way you'd go | One fingertip held down, glowing |
  - The gestures are pure CSS animations sharing one period, so they stay in step and cost nothing per frame. When a lesson is done while showing, it flares and fades from wherever its pulse was (`--from`). Its class is dropped on `animationend`, which stops the gestures looping unseen.
  - Lessons hide while a moment is playing or you're not alive.
  - With `prefers-reduced-motion: reduce`, a lesson shows its glyphs still instead of pulsing and looping its gesture, and fades without a flare when done.
- **The look key's lessons** (`cue()`) don't follow the control lessons: each waits for the moment it helps, and shows once that moment has lasted `LESSONS.wait` seconds, while you're alive, no moment is playing and no control lesson is showing (which takes the screen first). One shows at a time. Each is learned, and flares out if it's showing, as soon as you do what it shows, whether or not it ever came up.

  | Lesson | Its moment | Learned when | Desktop | Touch |
  |--------|------------|--------------|---------|-------|
  | map | The compass is up because you're starving (`compass.starving` with a target) | The map opens (`map.open`) | Tab held, in the dock, "map · hold" | A fingertip held on the mass readout, warming, "map · hold here" under it |
  | reset | Once the map's is learned, the camera more than `LESSONS.zoom` × `CAMERA_DISTANCE` (20) reach radii out while the map isn't moving it | The camera reset starts (`map.resetting`) | Tab tapped twice, "reset view · tap twice" | Two taps on the readout, the same words |

  The reset cue is quieter (`.quiet`, at 60% opacity): it's a convenience, not something you need. The touch versions are drawn at the readout from `lookElement`'s box, read as one shows and as the window changes size (`--look-x`, `--look-y`). `blackHole.debug.lessons()` says which are learned.
- **Slowed moments.** The first time you near a black hole heavier than you, and the first time you near a lighter one, time slows to `SLOW_MOTION.scale` (4%) while a label explains it:

  | Moment | Starts when | Label | In the world |
  |--------|-------------|-------|--------------|
  | heavier | Within `SLOW_MOTION.heavier` (6) of its danger radii while closing in and on screen, or half that regardless | "Heavier than you · Don't cross its ring" | Its solid ring pulses |
  | lighter | Within `SLOW_MOTION.lighter` (6) of your reach radii, and on screen | "Lighter than you · Bring it inside your reach to swallow it" | Its dashed ring pulses, and a pale ring with a "your reach" tag marks your reach |

  - The time scale eases down over `ease` (0.3 s of real time), holds for `hold` (3.5 s), then recovers over `recover` (0.8 s). It's interpolated as `scale^depth` (depth 0 to 1), so the change feels even. You can still steer and orbit the camera meanwhile; steering just acts in slow motion.
  - "On screen" means the hole's centre is inside 90% of the view, so on a narrow screen a hole at the edge waits until you turn toward it.
  - The label is pinned each frame (by `transform`) to the top of the ring on screen, and clamped to the viewport. The "your reach" tag sits under your reach ring. Letterbox bars slide in while time is slowed (they fade in instead with reduced motion).
  - With reduced motion (`reducedMotion()` in `settings.js`), the ring it lights glows steadily instead of pulsing. Time still slows, so you have time to read the label.
  - A moment ends early if you stop being alive or restart. If the black hole it's about is swallowed, it skips to the recovery.
  - The audio follows the time scale: while you're alive, the music's `playbackRate` drags toward half speed and the horizon filter closes toward 900 Hz. Once you're falling in, `fall()` and `swallowed()` take over both, as before.

## Pointer input (`pointer.js`)

- `createPointer({ camera, controls, element, settings, lookElement })` listens for pointer events on the canvas and keeps its own input state, the same way the HUD keeps its DOM. It adds the Touch tab to the settings menu, and hands its page out as `pointer.page`, where the haptics add their switch. It forgets every finger and button when the window blurs or the page is hidden, since one that was down then never lifts here.
- **Mouse.** Thrust grows from 0 at `POINTER.dead` to full at `POINTER.full`. Both are measured as on-screen distance from the black hole, as shares of the screen height, so the feel doesn't change with zoom or tilt. A cursor above the horizon falls back to the ray's flattened direction.
  - While the left button is down, OrbitControls is orbiting the camera, so the last push is held rather than following a cursor that moves with the camera.
  - The right button boosts. Pan is disabled, so OrbitControls doesn't use that button.
  - Holding a movement key calls `yieldToKeys()`, which ignores the mouse until it moves again.
- **Touch.**
  - `controls.touches` is set to `{ ONE: null, TWO: DOLLY_ROTATE }`, so one finger belongs to the game and two fingers move the camera.
  - Only a lone finger counts. A second finger cancels it, and nothing more happens until every finger has lifted.
  - What it does depends on the touch mode, picked in the **Touch** tab of the settings menu (only shown where `(any-pointer: coarse)` matches) and kept in `localStorage`. The default is `TOUCH_MODE` (`joystick`). `pointer.mode` reports the one in use.

    | Mode | Steer | Boost |
    |------|-------|-------|
    | joystick | A joystick centred where the finger lands (`STICK`) | Drag past `STICK.boost` × the ring |
    | follow | Toward the point under the finger, exactly as for the cursor (`POINTER`) | Double-tap and hold: a touch landing within `DOUBLE_TAP.gap` of a tap shorter than `DOUBLE_TAP.tap` |
    | tilt | Tip the phone, measured from a level reading (`TILT`) | Any lone finger held down |

  - **The look key.** A touch on `lookElement` (the HUD's mass readout, `hud.lookElement`) held for `LABELS.press` seconds makes `pointer.looking` true until it lifts. The element captures the pointer, so sliding off it still lets go, and a long press doesn't open the context menu. It isn't a long press on the canvas, because a finger held still there already means something in every mode (a gentle drift, heading for it, or boosting with tilt). Since the canvas and OrbitControls never see that touch, it doesn't count as a second finger: you can hold it and steer with another.
  - **Joystick.** The `.bh-stick` element is moved only on pointer events, not every frame. Its **Visible** switch hides it; the joystick works the same either way.
  - **Tilt.** It reads `deviceorientation`. From `beta` and `gamma` it works out which way a marble on the screen would roll (gravity along the screen, which doesn't depend on the compass heading `alpha`), then turns that into screen axes using `screen.orientation.angle`. The first reading, after you pick tilt, is the level that the lean is measured from. A retry or restart (`recentre()`), picking tilt again, or the screen rotating all take a new level. The lean's size, as an angle, goes through the `TILT.dead` / `TILT.full` ramp, and its direction maps onto the camera axes: tipping the top away is forward, like pushing the joystick up.
  - Where `DeviceOrientationEvent.requestPermission` exists (iOS, and some Chrome builds), tilt asks first. Browsers only show that prompt during a tap, so if tilt is a remembered choice at load, it asks at the next tap. If permission is refused, or no reading arrives within 2 s (there's no sensor, or the page isn't served over https), Tilt is greyed out and you steer with the joystick. The stored choice stays, in case it works next time.

## Audio (`audio.js`)

Every sound is synthesised with the Web Audio API. There are no audio files, and `three` is still the only dependency. `createAudio({ camera, settings })` keeps its own nodes, the same way the HUD keeps its DOM, and adds the Sound tab to the settings menu: the Sound switch, the Volume sliders and the Feeding section.

- **Startup.** Browsers allow sound only after a click, tap or key press (`pointerdown`, `pointerup`, `touchend` or `keydown`). Building everything at the first one stalled the game for about 0.9 s with the CPU throttled 4×, as DevTools does for a mid-range phone, just as you started to play. So it's built in two steps:
  - `prepare()` does the slow part: the `AudioContext`, the noise buffers and the reverb, whose impulse the browser transforms up front. That's about 0.5 s at the same throttling. It also starts rendering the sound effects (see Events, below). `requestIdleCallback` runs it once the page has loaded and gone idle, unless you're muted. The context starts suspended, and stays suspended even where the browser would allow autoplay.
  - `start()`, at the first click, tap or key press, wires up the nodes, starts the sources and resumes the context, in about 60 ms. No source starts before then, since Chrome warns about each one that starts on a context no gesture has unlocked. If you tap before `prepare()` has run, `start()` runs it first.

  The music doesn't need a gesture to render, so that starts as soon as the module loads.
- **Latency.** On a phone or tablet (`(pointer: coarse)`), the context asks for `latencyHint: 'playback'`: a bigger buffer, so sound arrives a few tens of milliseconds later, but the audio thread can ride out a busy frame instead of breaking up. Elsewhere it asks for `'balanced'`, a little bigger than the smallest the device can do (`'interactive'`), which broke up on busy desktops too.
- **Glides.** The layers are set 20 times a second, mostly to the value they already have. `glide()` remembers each `AudioParam`'s target and skips a glide toward the same value, since every automation event is handed to the audio thread.
- **Mixing.** Each bus sets its level from `AUDIO` in `config.js`:

  ```
  music ────┐
            ├─► horizon (lowpass) ──┐
  ambience ─┘                       ├─► master ──► highpass 30 Hz ──► limiter ──► speakers
  effects ──────────────────────────┤
  reverb (generated impulse) ───────┘
  ```

- **Music.** A 40 s loop in D minor: four chords of detuned sawtooth pads, a root drone, a high shimmer, and a sparse hummed melody, all in a 6 s reverb. It's rendered once in an `OfflineAudioContext` at 32 kHz and played by a looping `AudioBufferSourceNode`.
  - **Hums.** Each melody note, star chime and note of the reward chord is a hum (`hum()`, rendered ahead like the rest of the effects): two sines a few cents apart, so they beat slowly, with quiet harmonics and no strike. In the melody, they swell up at the pad's own pitch.
  - Everything still sounding after the 40 s (the last chord's release, the hums and the reverb) is added back onto the start of the buffer. That's what the next pass round the loop would hear, so the loop has no seam. The source loops at 40 s (`loopEnd`), so the tail left in the buffer is never played.
  - The loop is brought up to level by the gain it plays through, `0.9 / peak`, rather than by rescaling its samples. When the render finishes, the main thread only folds the tail in and finds the peak. Rescaling every sample, or copying them into a buffer of their own, held the game up for a moment on a phone.
  - The melody's timing comes from the music's own `mulberry32` seed, never the universe's stream.
- **Ambience.** These layers run all the time and follow the game at 20 Hz:
  - wind: band-passed pink noise, brighter and louder with speed
  - rumble: low brown noise, heavier as you grow
  - tension: two low sawtooths a semitone apart, opening up and throbbing faster as `danger` rises. The music also backs off as `danger` rises.
- **Feeding.** While `appetite` is up, you hear a swirl of band-passed noise with one of the `FEEDS` under it. Past the Eddington limit, a hiss of high-passed noise rises over it with your `outflow` (gain ∝ √outflow, brighter as it grows), whichever feeding sound you've picked. Each star crossing your shadow also plays a short hum from the D minor pentatonic scale, D3 to D4. Chimes are rate-limited to one every 60–220 ms, louder when more stars land at once.
  - Only the chosen feeding sound is built and running (`useFeed()`). Picking another fades the old one out, stops its sources and disconnects it, then builds the new one from `FEED_SOUNDS`. Keeping all six running, silent but the one you hear, used to cost the audio thread about a fifth of its work. Each one's `follow(feeding)` sets it from the feeding rate at 20 Hz. Gulps are events instead, fired from `update()`.

    | Key | Sound |
    |-----|-------|
    | `crackle` | Sparse, bright clicks above 1.8 kHz (the original) |
    | `tuned` | Pink noise through six narrow band-passes on D minor chord tones (D2 up to D4), like breath across a bottle. The top three come in as feeding rises |
    | `drone` | A low D–A chord of slowly beating oscillators, whose lowpass opens as feeding rises |
    | `rain` | Longer, sparser grains than the crackle, kept between 250 and 800 Hz, and pattering faster as feeding rises |
    | `whoosh` | Low brown noise panned around you at the disk's speed, swelling as it passes the middle |
    | `gulps` | Soft low notes sliding down into place, 1 to 4 a second as feeding rises |

  - Which one plays is the player's choice. The default is `AUDIO.feeding` (`tuned`). The **Feeding** section of the settings menu's Sound tab picks another, which is kept in `localStorage`. Picking one plays it for 2.5 s as if you were feeding hard, so you hear what you chose without flying into stars. Their levels were matched by measurement, allowing for low sounds seeming quieter, so switching doesn't change how loud feeding is.
- **Events.** `fall()`, `swallow()` and `merge()` in `game.js` call these, and step 10 of the frame calls `sideChange`:

  | Call | When | Sound |
  |------|------|-------|
  | `sideChange` | A black hole near you changes sides | Two hummed notes: A3 up to D4 if it's now prey, A3 down to E♭3 if it now outweighs you |
  | `pull` | A black hole starts falling into you | A rising rush |
  | `devour` | You swallow it | A falling sub-bass thud, plus a hummed Dsus2 chord rolling upward |
  | `fall` | You start falling in | A wavering, falling tone over a building roar |
  | `swallowed` | You're swallowed | A final thud |
  | `distant` | Two other holes merge | A muffled thud, panned by the camera and quieter with distance (`heardFrom()`) |
  | `chirp` | Any two holes merge, you included | A sine (and a quieter triangle an octave up) rising from 50 to 330 Hz as (time left)^−3/8, louder as it rises, then ringing down at a little above that. At the merger's strength, panned like `distant` |

  When you fall in, the horizon filter closes and the music's `playbackRate` drops to a quarter, so time seems to stall. `reset()` opens the filter again, restores the rate, and silences any effect that's still ringing.

  **Every effect is rendered ahead.** `EFFECTS` holds a recipe for each one (a chime for each note of the pentatonic scale, a gulp for each of its three notes, and the seven above, with the reward chord apart from the thud). `renderEffects()` renders each into a mono buffer, one `OfflineAudioContext` after another at the live context's sample rate, starting in `prepare()`. They play from those buffers, one `AudioBufferSourceNode` each, with their level, pan and reverb set as they play. Synthesised live, each chime took 4 oscillators and 5 gains, and with several a second while you fed they were most of the audio thread's work: rendering 20 s offline with a reverb and 8 chimes a second took 5.8 s live, against 2.1 s from buffers (and 12.1 s against 3.7 s at 16 a second). That's what made the sound, music included, stutter whenever you fed. Until the effects have rendered, a moment after loading, they're silent. Their randomness (which note, where the noise starts) is baked in, apart from which buffer plays.

  Each effect plays through its own output from `shot(name, wet, pan, level)`. `shots` keeps it, so `reset()` can silence it, and `prune()` disconnects it every frame once its buffer is over. The reverb's tail carries on, since that lives in the convolver. **Give each recipe its true `length`**, since that's how long its buffer is. Anything left plugged into the graph costs the audio thread a little on every block, even when it's silent, and a node that JavaScript still holds stays plugged in. Effects used to be cleared only on a retry, so over a long game they piled up into the hundreds: 300 of them tripled the audio thread's work, and 1,000 left it barely keeping up even on a fast desktop CPU. On a phone, the sound broke up. Chimes and gulps go into `shots` too. Chrome would drop them once nothing holds them and their sources have stopped, but only when it next collects garbage, which this game makes rare. Until then they cost as much as if they were held: rendering 20 s offline with 1,000 finished, unreferenced chimes took 19–23 s without a collection, against 11 s with them disconnected.
- **Mute and volume.** The settings menu's Sound tab has a switch for Sound (the master mute, also **M**), a Volume slider for each of the three buses (Music, Ambience and Effects), and below them the Feeding choices (see [Settings](#settings-settingsjs)). Each setting is kept in `localStorage` (`black-hole:muted`, `black-hole:volume-music`, `-ambience`, `-effects`). The master mute fades out and then suspends the context, so muted audio costs nothing. A slider sets its bus's gain to `loudness(key, level)`: the bus's `AUDIO` gain times the square of the level, so halfway is about 12 dB down, closer to half as loud than a linear gain would be. At 0 the bus is silent but still runs. Music and Effects used to be switches (`black-hole:music-muted`, `black-hole:effects-muted`): a player who had one off starts its sliders at 0 (Effects' switch covered the ambience too). Moving the Effects slider plays the chosen feeding sound for a moment, as picking one does. The music's bus also backs off with danger, from wherever its slider is. The context is also suspended while the tab is hidden.

## Settings (`settings.js`)

- `createSettings()` builds the gear in the top-left corner and its panel, and owns nothing else. The panel is a row of tabs, each showing one page, so no page gets crowded. Each module adds its tab with `addTab(name)`, in the order they're created: the HUD's **Game** tab, the audio's **Sound** tab, the graphics' **Video** tab, then the pointer's **Touch** tab. A tab made with `{ touch: true }` only shows where `(any-pointer: coarse)` matches.
- Modules fill their page with `addGroup(page, heading)`, `addSwitch(parent, …)`, `addChoices(group, …)`, `addSlider(parent, label, title, onInput)` (a range from 0 to 100, handing `onInput` 0–1 as you drag) and `addButton(parent, label, key, onClick)`. A button has a line of small print under its label, and the key it's bound to beside it. A group with the `bh-columns` class puts its choices two to a row, as the feeding sounds are. `onClose(callback)` runs something whenever the panel closes, `close()` closes it, and `isOpen` says whether it's open (the game pauses while it is).
- The tab you picked stays picked while the panel is closed, and the tabs stay at the top while a long page scrolls.
- Each module keeps its own settings and remembers them with `readFlag` / `writeFlag` / `readChoice` / `writeChoice` / `readLevel` (a number kept within 0–1), which treat unavailable `localStorage` (private browsing, `file://`) as nothing stored.
- The panel closes on a click or tap outside it, or Escape. It scrolls when it's taller than the screen, as on a phone held sideways. Inputs blur after each change, so Space and the arrow keys go back to the game.
- **The back button.** On a touch screen (`touchScreen()`, the same `(any-pointer: coarse)` as the Touch tab), back opens the panel, and closes it if it's open. Back only stays on the page if there's a history entry of the page's own to go back to, so the menu keeps up to `BACK_GUARDS` (2) of them, same URL, pushed with `history.pushState()`: one on each `pointerup` with a user activation while there are fewer. Chrome skips entries a page adds without one, and may skip all but one added during the same activation, hence one per tap. Each `popstate` uses one up and toggles the panel, so open and close both work between taps, and a third back in a row leaves. A wrapped Android build would use the platform's back-button event instead.

## On phones (`haptics.js`, `wake.js`, `install.js`, the manifest)

- **Pausing.** `game.js` pauses on `visibilitychange` to hidden, on every device, while you're alive; `blur` still pauses only where the main pointer isn't coarse. On a touch screen a touch on the canvas carries on (`onTouch`), and the pause line says so ("tap to carry on"; `setStatus(paused, hold, fingers)`). That touch also starts steering, as any touch does.
- **Haptics.** `createHaptics({ settings, page })` adds a **Feel** group with a Vibration switch to the Touch tab (remembered as `haptics-off`), and calls `navigator.vibrate()`. `swallow(share)` plays `HAPTICS.swallow`, its buzzes scaled from 0.4 to 1 by the meal's size as the devour sound is; `sideChange(prey)` ticks once for prey and twice for a threat; `update(frameDelta, danger)` beats a pulse while `threatOf(danger)` (the growl's own curve) is over `HAPTICS.pulse.least`, its length and period from `pulseOf()`, and stops any buzz once the game is paused. A pulse or tick never cuts a buzz short. Nothing is asked of the browser unless it's a touch screen, the switch is on, reduced motion isn't, the page is showing and the page has had a user activation (Chrome warns in the console otherwise). Without `navigator.vibrate` (iOS) the switch is greyed out.
- **Wake lock.** `createWakeLock()` takes the Screen Wake Lock while `hold(true)` and the page is showing, and lets it go on `hold(false)`. The browser drops it whenever the page is hidden (a `release` event), and the next frame that wants it takes it again. A refusal is retried after 10 s. `blackHole.debug.awake()` says whether it's held. Embedded and headless Chromium refuse it, so it's only seen working on a real phone.
- **The manifest.** `public/manifest.webmanifest` (copied into the build as it is) names the game, opens it `fullscreen` with the loading screen's background, and lists PNG icons at 192 and 512 px, the 512 one also maskable, from `public/icons/`. `index.html` links it with an absolute path, which Vite rewrites to a relative one, so `start_url` and `scope` (both `.`) work under any base, a pull request's preview included. The icons are drawn by `node scripts/icons.js`, with no dependencies, and checked in. There's no service worker: Chrome installs without one now, and the game needs the network to load anyway.
- **The Install button** (`install.js`, in the Game tab through `hud.gamePage`). Chromium fires `beforeinstallprompt` once the page can be installed, possibly before the game has loaded, so the module listens from the moment it's imported and keeps the event. While it has one, the button is **Install** and calls its `prompt()` (each event can be shown once), hiding for good if `userChoice` is accepted or `appinstalled` fires. Without one, touch screens still get it, as **Add to home screen**, and pressing it shows how in its note (Safari's Share menu on iOS, detected from the user agent, or the browser's menu elsewhere); closing the menu puts the note back. It's hidden while the game runs installed (`display-mode` fullscreen or standalone, or `navigator.standalone` on iOS), and on a desktop browser that offers nothing. The browser's own mini-infobar is left alone (the event isn't `preventDefault()`ed).
- `npm run smoke` ends with a phone pass on an emulated touch screen: the manifest and its icons load, the Game tab has the Add to home screen button (headless Chromium offers no install), hiding the page pauses and a tap carries on, and two `history.back()`s open and close the menu without leaving the page.

## Checkpoints

Each core or rival you swallow makes a checkpoint due (`pending` in `game.js`). Step 10 of the frame saves it in the first frame where you're alive, nothing heavier is within `CHECKPOINT.safe` (8) of its danger radii, measured from the nearest point you'd coast to (`risk < 1 / safe²`, with `coastingDistance()` from `holes.js`: along `velocity / DRAG` ahead of you, so a merger's kick toward something heavier waits), and no rival is hunting you. The HUD's vignette still uses `danger`, from where you are. So a retry never drops you somewhere you can't get away from. If you're swallowed before it's saved, Retry goes back to the checkpoint before.

- `saveCheckpoint()` copies everything that changes as you play (`snapshot()`), names it after what you swallowed, and stores it (see below):
  - each of the opening's fields' alive flags (bit-packed with `pack()` from `stream.js`), remaining count and rotation
  - the streamer's deltas (`streamer.save()`, which first notes the state of every cell still built). Each field in a delta keeps its star count beside its bits (`{ eaten, remaining, count }`), and when the cell is built again `fill()` puts it back through `restoreField()`, which skips (and forgets) one whose count or length doesn't match the field just built. So a save from before an update that changed how the cells are laid out loses the stars you'd eaten there instead of eating others.
  - each black hole by key, with its slot, kind, name, starting mass, mass, spin, sizes, state, eater (by key), fall progress, feeding (rate, appetite, Eddington allowance and outflow), side of you, position, velocity and rival AI (its galaxy by key)
  - the disk pool (`disk.save()`, live particles only, with their clocks in the wind, when each was torn apart and the disk's clock)
  - the stats, the places you've been named (`visited`), whether you've won, and the camera's offset and zoom

  The opening's alive flags are most of it, about 77 KB. Only the last checkpoint is kept.
- **It survives a reload.** `save.js` stores it in IndexedDB (database `black-hole`, or `STORAGE` in a pull request's preview, store `saves`, key `checkpoint`) as `{ version, seed, checkpoint }`. A checkpoint is plain objects, typed arrays, a `Map` and `Vector3`s, so IndexedDB takes it as it is. The `Vector3`s come back as plain `{ x, y, z }`, which is all `restore()` reads. When the game starts, it loads the stored one, and if `fits()` (the same `SAVE_VERSION` and `UNIVERSE_SEED`, a field for each of the opening's with the right number of bits, and every part there), restores it and says "Carrying on ·" and its name where the checkpoint note goes. One that doesn't fit, or throws while being restored, is deleted (after a throw, the game resets). Nothing's restored if you've swallowed something or started over before the load comes back, nor in development with `?tier=N`. Start over deletes it.
- **Leaving stores where you are.** Hiding the page (`visibilitychange`) or closing it (`pagehide`) calls `leave()`, which stores a checkpoint of kind `left` (no name: the HUD says "Carrying on" alone, and Retry "where you left off") if it was safe enough in the last frame (`leavable`, worked out in step 10 beside `safe`), you're alive, the last visit's save has been read (`loaded`), and nothing was stored in the last `CHECKPOINT.leaveGap` (2) seconds of game time (`storedAt`). Safe enough is looser than a checkpoint's test: nothing heavier within `CHECKPOINT.leaveSafe` (2) of its danger radii, and no rival hunting you. A checkpoint's 8 danger radii would rule out nearly every moment you're eating a galaxy, since its core outweighs you until you've eaten most of it (at tier 4, anywhere inside about 0.9 of the galaxy's radius), and that's when people leave. To make up for it, `restore()` pauses the game when it puts back a `left` checkpoint, so you come back to it as you left it. The pause on hiding means closing a hidden page stores nothing twice. It's only stored: Retry in this visit still goes back to the last checkpoint, and the next visit carries on from this one. Coming back to the page after it stored one says "Saved" where the checkpoint note goes (`hud.noteSaved()`). Without IndexedDB (some private windows), each call warns and settles, and checkpoints last until a reload as they used to. **Bump `SAVE_VERSION`** when a checkpoint's shape changes.
- `npm run smoke` checks the round trip: it plays for a moment, saves a checkpoint through `window.blackHole.debug.save()`, reloads, and compares the checkpoint with the game straight after it was restored (`debug.resumed`, before a frame has passed), both summed up by `summarize()` in `save.js` (which `test/save.test.js` checks reads the same after IndexedDB's round trip and whatever slots the black holes had). Then it plays on for 3 s of game time, hides the page, and does the same with what `leave()` stored (`debug.left()`). Cores of cells that the streamer did or didn't build again don't count, since which cells are open depends on more than where you are.
- `restore()` puts the opening's alive flags back and uploads them whole, like `reset()`. The black holes and cells then go back in this order:
  1. `streamer.load()` drops every record (freeing their cores) and takes the saved deltas.
  2. Every rival is removed and the saved ones are made again.
  3. You go back to where you were, and `streamer.sync()` opens the cells around you, making their cores from the deltas.
  4. Every saved state goes back to the black hole with its key. Then eaters and rivals' galaxies are relinked by key. A hole saved falling into something that didn't come back is set back to `alive`.
  5. `disk.load()` moves each particle to its black hole's new slot (a slot-to-slot `remap`).

  Jets are cleared, not saved. `disk.load()` sets the draw range to 0 until the next `update()` places the particles and uploads them. The cells' fields arrive from the worker a few frames later, with the stars you'd eaten still gone.
- `reset()` and `restore()` both end in `resume()`. It puts the camera back on you, clears the jets, drops a checkpoint that was still waiting, hides the end card, ends any slowed moment, re-levels tilt and resets the audio.
- **R** (held while you're alive) and Retry call `retry()`, which also unpauses: the last checkpoint, or `reset()` if there isn't one. Start over (`startOver()`) forgets the checkpoint and resets.
- Anything you add that changes during play has to be saved and restored here too. Otherwise a retry carries it over from the run you just lost. Changes inside a cell of the endless universe belong in its delta, so they also survive the cell being dropped.

## Lifecycle

`dispose()` removes the window listeners (keyboard, blur, visibility, the tap that carries on, the back button's), the Video tab's density and fullscreen listeners, the pointer, look and tilt listeners, the haptics' reduced-motion listener (stopping any buzz), the wake lock, the audio's unlock and visibility listeners and its idle build, the Start over button's timer, the map's OrbitControls listener, and the HUD, hints, map, joystick and settings menu elements. It stops the streamer's worker, closes the `AudioContext`, and disposes the post-processing passes, the composer, and every geometry, material and texture in the scene. It leaves the renderer, camera and controls alone, because the host owns them.
