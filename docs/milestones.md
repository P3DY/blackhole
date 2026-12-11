# Milestones

The [roadmap](roadmap.md) cut into pieces you can play and review one at a time. The `/milestone` skill (`.claude/skills/milestone/`) works through this list from the top: it takes the first milestone that's **Todo** and not waiting on a decision, builds it on a branch, checks it, and opens one pull request with a preview to play. Nothing else starts until that pull request is merged or closed.

## How this list works

- **Order is priority.** Reorder freely; the skill always takes the first one it can.
- **Status** is **Todo**, **In review (#N)** or **Done**. The milestone's own pull request sets it to Done, so merging is what finishes it. A closed, unmerged pull request puts it back to Todo; add what was wrong under it.
- **Done when** is what makes a milestone finishable without asking: what has to be true, which checks must pass. Keep it concrete.
- **Play** is what you do with the preview to judge it. Each pull request copies it into its checklist.
- **Your call** marks a decision only you can make. The skill asks it before starting, writes your answer in under it, and carries on. If you'd rather not decide yet, it moves on to the next milestone.
- **Size.** A milestone should take about fifteen minutes to play through and review. If one turns out bigger, the skill splits it here first and does the first part.
- **Later phases** are listed coarsely. Split them into milestones like the ones above them when they come up.

Every milestone also has to pass lint, the unit tests, the build and the smoke test, keep [Keeping it immersive](gameplay.md#keeping-it-immersive), and update the docs it changes (taking the item out of [improvements.md](improvements.md) or the roadmap once it's built).

## Phase 0: foundation

### M1 · A dev profiler

Status: Done

The tooling item in [improvements.md](improvements.md#tooling), so every later milestone can show what it costs.

- **Done when:** `?profile` in a playtest build times the sections of `update()` (AI and movement, streaming, fields, capture, disk, jets, rings, camera and lenses, HUD, hints, audio) into `window.blackHole.profile`, with median, 95th and 99th percentiles. The smoke test prints them for each tier it plays. Nothing is timed without `?profile`. architecture.md says how to use it.
- **Play:** open the preview with `?profile&tier=10`, fly for a minute, and run `blackHole.profile` in the console.

### M2 · Phones draw less

Status: Done

The [phone performance](improvements.md#phones) items for the GPU: a density uniform that draws every Nth star on slow settings (brightening the rest), cheaper bloom and a lower lens cap on Low, one Low / Medium / High preset in the Video tab chosen from the first seconds of `pacer.js`, and a 30 fps option.

- **Done when:** the preset and the 30 fps option are in the Video tab and remembered; Low draws visibly fewer stars with the same overall glow; star counts, seeds and saves are untouched; the smoke test passes on each preset.
- **Play:** on your phone, open the preview, try Low, Medium and High at tiers 0, 4 and 10, and the 30 fps cap. Note how smooth each feels and how warm the phone gets.

### M3 · Behaving like a phone app

Status: Done

From [Phones and an Android build](improvements.md#phones-and-an-android-build): a screen wake lock while playing, pausing on `visibilitychange` on every device, the back button opening and closing the pause menu, haptics with a switch in the Touch tab, and a web manifest with icons.

- **Done when:** each of those works in a phone browser, haptics are quiet under reduced motion, and the preview can be installed to the home screen.
- **Play:** on your phone: steer by tilt for two minutes without touching the screen; switch apps and come back; press back in play and in the menu; feel a swallow; add it to the home screen and open it from there.

### M4 · Saves that survive updates

Status: Done

The [save gap](improvements.md#robustness): store each cell delta's star count (or a fingerprint of the constants that shape the universe) and skip deltas that don't match. Plus a checkpoint on `pagehide` and `visibilitychange` when it's safe.

- **Done when:** a unit test shows a delta of the wrong length is skipped rather than unpacked; the smoke test's reload check still passes; `SAVE_VERSION` is bumped if the shape changes.
- **Play:** eat part of a galaxy past the opening, switch away and close the tab, reopen: you should be close to where you left.

### M5 · Split `game.js`

Status: Done

Before phase 1 adds systems as big as the rival AI. Move the rival AI and one or two other self-contained parts into factories in their own modules, the way the disk and jet pools are, with no change in behaviour.

- **Done when:** `game.js` is markedly shorter, no behaviour changes (the smoke test's numbers at each tier are in line with before), and architecture.md's module graph is updated.
- **Play:** a normal five-minute run at tiers 0 and 10. Nothing should feel different.

### M6 · The map

Status: Done

[The map on the look key held longer](improvements.md#gameplay-and-ux), which is also the camera reset.

- **Done when:** holding the look key past a moment pulls the camera up and out while game time slows, names show over what's around, eaten-out places dim, the compass's target is marked, and letting go glides back to the default view. Works on touch (a longer hold on the mass readout).
- **Play:** at tiers 0, 4 and 14, hold the look key; zoom out with the mouse and use the map to come back.

### M7 · Teaching the look key

Status: Done

Nothing teaches the look key, so the labels, the map and the camera reset are only found by reading the docs. A lesson for it in `hints.js`, on desktop and on touch screens, shown when it first helps rather than straight after the control lessons ([Keeping it immersive](gameplay.md#keeping-it-immersive): only when it matters).

- **Done when:** the first time the compass turns up because you're starving, a looping gesture shows how to hold the look key: a held Tab key on desktop, and on a touch screen a finger held on the mass readout, drawn at the readout. It retires once you've opened the map. The first time you zoom the camera well out past the default view after that, a quieter cue shows the double tap that resets it, and retires once you've used it. Both are remembered across reloads like the other lessons, follow reduced motion, and are in gameplay.md's Hints section and tuning.md.
- **Play:** open the preview fresh (it keeps its own lessons) on a desktop and on your phone, and drift out of the home galaxy until the compass shows: the lesson should appear; hold to open the map and it goes. Then zoom right out: the reset cue should appear; double-tap and it goes.

### M8 · Reading the balance

Status: Done

The violet blend between red and blue by mass ratio, and the log-scale progress bar on the pause screen and end card ([Gameplay and UX](improvements.md#gameplay-and-ux)).

- **Done when:** a heavier hole's ring and photon ring move from red through violet to blue as you near and pass its mass, the side change's flare and notes are unchanged, and the bar shows on pause and the end card only.
- **Play:** at tier 0, feed beside the home core and watch it turn; pause to see the bar.

### M9 · The shortcut

Status: Done

Skipping ahead beat the main path (now [Stars are worth no more than ones your size](gameplay.md#galaxy-tiers-why-the-game-scales)).

- **Your call:** which fix: cap what a star gives by the eater's mass, make stars far above you too heavy to pull loose, make skipping dangerous, or move Cartwheel away. Then narrow the compass (`COMPASS.fit`) to match.
  Decided: cap what a star gives by the eater's mass.
- **Done when:** a new player flying the rim of Cartwheel from the start no longer outgrows tier 1 without eating the home galaxy (or, for "dangerous", is likely to die trying); balance tests cover it.
- **Play:** from a fresh start, fly straight to Cartwheel's rim and along it.

### M10 · Volume and the boost lesson

Status: Done

Volume sliders for music, ambience and effects, and retiring the boost lesson after a few loops unseen. Split from the old "Controls and sound settings", with gamepads moved to M10b.

- **Done when:** the three sliders work and are remembered; the boost lesson stops on its own.
- **Play:** turn the music down without muting it; play a few minutes without boosting.

### M10b · Gamepads

Status: Todo

Gamepad support ([Gameplay and UX](improvements.md#gameplay-and-ux)). Split from M10 and left for later.

- **Done when:** a standard gamepad steers, boosts, turns the camera, pauses and holds the look key.
- **Play:** a run with a controller.

## Phase 1: a deeper loop

### M11 · Doppler beaming and merger chirps

Status: Done

The cheap, purely sensory part of [Physics that plays](roadmap.md#physics-that-plays): the side of every disk turning toward the camera brighter, and every merger playing a chirp and sending a ripple through the lens pass.

- **Done when:** the disks are brighter on their approaching side at every zoom; a merger chirps (rising, then a short ringdown) and ripples the screen around it, quieter and smaller the further away, and still under reduced motion.
- **Play:** at tier 4, orbit the camera around your disk; swallow a rival; watch two rivals merge.

### M12 · Merger kicks

Status: Done

[Mergers you can feel](roadmap.md#physics-that-plays): the merged hole is kicked, hardest for equal masses.

- **Done when:** every merger kicks the merged hole by a speed set by the mass ratio (constants in `config.js`, documented in tuning.md); a kick can't carry you across a heavier hole's shadow at the moment of a checkpoint; tests cover the kick's size.
- **Play:** swallow a rival near your own mass, and one much smaller; feel the difference.

### M13 · The Eddington limit

Status: Done

[The Eddington limit](gameplay.md#feeding): feeding past a cap blows the excess out as a wind.

- **Your call:** whether the cap is what the feeding meter's "full" already means (`FULL_FEED`), or set apart from it.
  Decided: the cap is `FULL_FEED`. A full meter is the limit.
- **Done when:** past the cap, disk matter is flung outward instead of crossing your shadow, and nearby holes can eat it; the hiss is in the feeding sound; the balance tests still hold and tuning.md says how the cap paces each tier.
- **Play:** dive straight into a galaxy's bulge at tier 3, then feed along its rim, and compare how fast you grow.

### M14 · Spin

Status: Done

[Spin](gameplay.md#spin), and reframing the drain (from [Physics that plays](roadmap.md#physics-that-plays)).

- **Your call:** whether boosting spends spin before mass, and what happens to the idle drain (keep it unnamed, or replace it).

  Decided: boosting spends spin before mass; the idle drain stays as it is, unnamed (`DRAIN`, never called Hawking radiation).
- **Done when:** spin grows with feeding and scatters on mergers; it raises what matter is worth, the jets' strength and the Hills mass (pass it to `tidalRadius()` in `disk.js`); a spinning hole's shadow is flattened on one side and its ring brighter on one side, with the warp untouched; the hunt inequality is rechecked in tests if boosting changes.
- **Play:** feed hard at tier 2 and watch your shadow change; merge with a rival and watch it again.

### M15 · Tidal disruption

Status: Done

[Tidal disruption](roadmap.md#physics-that-plays): stars stretch and flare as they fall in, until you pass the Hills mass, where they vanish whole.

- **Done when:** captured stars stretch along their orbit and flare below the limit, and go out without a flare above it (spin raises it); the change is noticeable around the Milky Way's tier.
- **Play:** feed at tier 1, then at tier 5.

### M16 · Friction and slingshots

Status: Todo

Dynamical friction and slingshots (from [Physics that plays](roadmap.md#physics-that-plays) and [Smaller additions](roadmap.md#smaller-additions)).

- **Done when:** drag grows with the stars around you; grazing a heavier hole's red ring without crossing it gives a kick or pays back boost, shown with a flare and a whoosh; rival paces and the hunt inequality are rechecked.
- **Play:** fly through a bulge and then between galaxies; skim a heavier core's ring.

### M17 · Companions, first kinds

Status: Todo

[Companions](roadmap.md#companions): the system and its first two kinds, the pulsar and the globular cluster.

- **Your call:** how you pull a companion in early (a key, steering into it, boosting toward it).
- **Done when:** these two can be captured into orbit, give their effect while they spiral in, can be pulled in early, are kept in checkpoints and cell deltas, appear from a new seeded stream per cell, and are capped at `MAX_COMPANIONS`.
- **Play:** at tiers 1 to 4, catch one of each, keep one, swallow the other early.

### M18 · Companions, the rest

Status: Todo

The magnetar, the intermediate-mass black hole and satellite galaxies; rivals holding companions.

- **Done when:** as M17 for these three; an intermediate-mass hole takes a slot within the capacity limits; swallowing a rival passes on its companions.
- **Play:** at tiers 4 and 14, catch each kind.

### M19 · Mechanics for groups and clusters

Status: Todo

[A mechanic for each scale](roadmap.md#a-mechanic-for-each-scale) for bands 12 to 16: hot gas that feeds slowly and drags, and cores in pairs.

- **Done when:** clusters have glowing gas that feeds and slows you, some groups have orbiting core pairs, and each is explained once in the place name's subtitle the first time.
- **Play:** at tiers 12 and 15.

### M20 · Mechanics for superclusters and walls

Status: Todo

Threads as fast lanes, and voids that cost more, for bands 17 and up.

- **Done when:** threads are brighter and speed you along them, voids are darker and quieter and drain you faster, each explained once.
- **Play:** at tiers 18 and 22.

### M21 · Rivals with characters

Status: Todo

[Rivals with characters](roadmap.md#smaller-additions) for the seven named rivals.

- **Done when:** each named rival moves and sounds distinctly, the hunt inequality holds for each in tests, and gameplay.md's rival table says how each behaves.
- **Play:** meet each of the seven in the opening.

### M22 · Feeding streaks

Status: Todo

[Feeding streaks](roadmap.md#smaller-additions), riding just under the Eddington limit.

- **Done when:** holding the meter near full builds a streak that widens your reach or strengthens your jets, shown by a brighter disk, longer jets and a layer in the music, with no meter of its own.
- **Play:** feed steadily through a galaxy at tier 3.

## Later phases

Split each of these into milestones like the ones above when it comes up.

- **Phase 2:** the eras; evaporation and the bounce; cycles and their mutations; records, goals and seeded runs. See [the ending and cycles](roadmap.md#phase-2-the-ending-and-cycles).
- **Phase 3:** the codex and first-meeting facts, with sources; more real names. See [names, facts and the codex](roadmap.md#phase-3-names-facts-and-the-codex). Every fact needs your check before it ships.
- **Phase 4:** megastructures, then the beacons' story. See [megastructures](roadmap.md#phase-4-megastructures).
- **Phase 5:** the Electron build for Steam, the Android build, the iOS build, then store assets. See [store release](roadmap.md#phase-5-store-release).
