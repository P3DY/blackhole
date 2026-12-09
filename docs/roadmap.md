# Roadmap

This page plans the way from the prototype to a release on PC and phone stores: what to add, in what order, and what each addition touches in the code. [improvements.md](improvements.md) keeps the bugs and smaller fixes; this page is the larger direction. Nothing here is designed in detail yet. Each item says what it is, what it rests on in real astronomy, how it shows itself in the world, and where it would live, so the design can start from there.

[milestones.md](milestones.md) cuts it into pieces to build and review one at a time.

Every item has to pass [Keeping it immersive](gameplay.md#keeping-it-immersive): say it in the world first, only when it matters, on request, fading with familiarity, and bookkeeping kept off the play screen.

## Where the game stands

The opening is hand-made and varied. Past it, tiers 7 to 27.8 change what you see and what it's called, but you play the same loop twenty times over: eat stars, take the core, dodge or eat rivals, move on. Winning shows a card, and then you drift out beyond the observable universe with nothing left to do. Those are the two gaps that matter most for a release: **the loop needs depth that changes with scale**, and **the game needs an ending**. Facts, companions and megastructures make it richer, but they come after those two.

## Principles

- **Realism as mechanics.** Most of the new depth comes from real black hole physics that also makes a choice for the player: the Eddington limit, spin, merger kicks, tidal disruption. Pick physics that plays well, and use realism that doesn't (beaming, the shape of the shadow) as free texture.
- **Plausible, not accurate.** Real timescales, real emptiness and real growth rates aren't fun, and black holes can't thrust. Those stay fiction. What the game *tells* you as fact (the [codex](#phase-3-names-facts-and-the-codex)) has to be true, so where the fiction and the facts meet, the fiction gives way (see [Hawking radiation](#reframing-the-drain)).
- **Everything scales.** Like speed, reach and the camera, every new system is measured in shadow radii and mass ratios, so it works the same at every tier.

## Phases

In order. Each phase needs the one before it, apart from phase 3, which can start any time.

| Phase | What | Why first |
|------:|------|-----------|
| 0 | [Foundation](#phase-0-foundation) | Phones, the interface and saves have to hold up before anything is added |
| 1 | [A deeper loop](#phase-1-a-deeper-loop) | The biggest weakness: the same loop from tier 7 to 27.8 |
| 2 | [The ending and cycles](#phase-2-the-ending-and-cycles) | A store game needs an end, and cycles give it replay |
| 3 | [Names, facts and the codex](#phase-3-names-facts-and-the-codex) | Cheap, charming, and a store-page line on its own |
| 4 | [Megastructures](#phase-4-megastructures) | Rare spice and a thread of story, once the rest is solid |
| 5 | [Store release](#phase-5-store-release) | Packaging, store features and assets |

## Phase 0: foundation

Most of this is already planned in [improvements.md](improvements.md):

- **Phones.** Everything under [Phones and an Android build](improvements.md#phones-and-an-android-build) and the [phone performance](improvements.md#phones) work. A wrapped build runs on the same engine as the mobile browser, so none of the store builds play better until this is done.
- **The interface.** The compass already shows only while you starve and the labels on the look key; what's left is the map on the look key held longer, and the violet blend between red and blue ([Gameplay and UX](improvements.md#gameplay-and-ux)). The new systems below lean on the map and the look key to show detail on request.
- **Saves that last.** The [save gap](improvements.md#robustness): once players keep saves across updates, a change to `cosmos.js` could unpack old cell deltas onto the wrong stars. Every phase below changes the checkpoint's shape, so close this before the first public build.
- **Split `game.js`.** It's one closure of about 1,300 lines, and phases 1, 2 and 4 each add a system as big as the rival AI. Move them into factories in their own modules (`satellites.js`, `eras.js`, and so on) that take what they need from `createGame()`, the way the disk and jet pools do, rather than growing the closure.
- **Gamepads** (in improvements.md), since Steam and the Steam Deck expect them.

## Phase 1: a deeper loop

### Physics that plays

Ranked by how much play each adds.

**The Eddington limit.** Real black holes can only feed so fast: past a point the light from the infalling gas pushes the rest away. Here, feeding faster than a cap blows the excess out of your disk as a wind instead of letting it in. Greed stops paying, and steady feeding beats gorging on a galaxy's center. The cap could simply be what the feeding meter's "full" already means (`FULL_FEED`). The wind shows as disk particles flung outward and a hiss in the feeding sound, and anything nearby can eat what you blew away. Because the mass is still there, just slower to arrive, the balance rule `1 + STARS_MASS + CORE_MASS ≈ TIER_GROWTH³` still holds, but how long each tier takes changes, so check the pacing and the rivals' feed timers.

**Spin.** A black hole's spin runs from 0 to just under 1. Feeding from a disk that turns one way spins you up; mergers can scramble it. Spin raises how much of the infalling matter's energy comes out as light (from about 6% at no spin to over 30% near the maximum) and powers the jets. In the game, spin could make captured matter worth more and the jets stronger, so it's a second thing to grow besides mass. It shows in the world: a fast-spinning hole's shadow is flattened on one side, and its photon ring is brighter on the side turning toward you. That's a change to the lens pass. It must not change the warp, unless the field shader and `warpToward()` in `holes.js` change together (see the [two copies of the warp](../CLAUDE.md#invariants-that-span-files)).

**Mergers you can feel.** When two black holes merge they ring out gravitational waves, and the merged hole can be kicked away, usually at hundreds of km/s and in rare cases thousands. Every merger here plays a chirp (a rising sweep, then a short ringdown), sends a ripple out through the lens pass (screen space only, not the warp), and kicks the merged hole. Equal masses kick hardest, and a small rival barely moves you. A kick that throws you across a galaxy is a risk to plan around before you swallow a rival near your own size. Rivals merging with each other get kicked too, which the merge thud already covers in sound. The kick goes through `move()`, and a kick toward a heavier hole needs checking against the checkpoint's safety rule.

**Tidal disruption.** A star that comes close to a black hole is stretched into a stream before it falls in, and flares. Captured stars here could stretch along their orbit and brighten as they go. Then a real turn: above about 10⁸ M☉ (for a sun-like star around a hole that isn't spinning), a star crosses the horizon *before* it's torn apart, so it vanishes without a flare. In this game's units that's around the Milky Way's tier, so past it, stars stop flaring and just go out. Spin raises the limit, which ties it to the spin above. This lives in `disk.js` and its shader.

**Doppler beaming.** The side of a disk moving toward you looks brighter, as in the Event Horizon Telescope's image of M87\*. A cheap change to the disk shader, with no gameplay.

**Dynamical friction.** A heavy body moving through a crowd of stars is slowed by the wake it pulls behind it. Here, drag would grow with how dense the stars around you are: slow in a galaxy's bulge, fast through the space between. It makes the gaps between galaxies the fast lanes. The spatial grid already knows the density. Check the rivals' paces (`RIVAL_PACE`) and the hunt inequality in [tuning.md](tuning.md#rivals), since drag slows a fleeing player as much as a hunter.

#### Reframing the drain

`HAWKING` takes 0.3% of your mass every second, and calls it Hawking radiation. Real supermassive black holes are colder than the cosmic microwave background, so they gain more from it than they radiate, and wouldn't evaporate for longer than the universe has existed many times over. A codex that teaches real facts can't sit beside that. Two options:

- **Boosting spends spin.** Jets really can draw on a black hole's rotation (the Blandford–Znajek process), and up to 29% of a maximally spinning hole's mass is the energy of its spin. Boosting could burn spin first and mass only once spin runs out. That changes the hunt inequality, which assumes boosting costs `BOOST_COST` of your mass; rework it in `test/config.test.js` and tuning.md.
- **The idle drain** has no clean real counterpart. Keep it as a game rule but never call it Hawking radiation on screen, or replace it with a different pressure, such as rivals and cores that keep growing while you don't. Decide this with the balance, since the drain is what makes starving dangerous.

True Hawking radiation then belongs to [the ending](#evaporation), where it's real.

### A mechanic for each scale

Moved from improvements.md. Each band of `BANDS` should play differently: a cluster's hot gas that feeds you slowly but drags on you; a supercluster's threads as fast lanes, with more thrust along them; voids where everything costs more; cores that orbit each other in pairs (OJ 287 is a real pair, see [the codex](#phase-3-names-facts-and-the-codex)). Each would live in the cell's plan (`cellAt()` in `cosmos.js`) and anything that changes during play in its delta. Show each one in the world, with a glow for the gas, brighter threads, and a darker, quieter void, and explain it at most once, in the place name's subtitle the first time you meet it.

### Companions

Some captures don't go straight into the disk. They settle into a wide orbit around you and slowly spiral in, the way a small body spirals into a big black hole as it sheds gravitational waves (an *extreme mass-ratio inspiral*). While one orbits, it gives you something. Pull it in early and you get its mass now; let it orbit and you keep its effect until it falls in on its own. That choice is the point.

They scale like everything else, so what orbits you changes with the band:

| Companion | Where | While it orbits | How it shows |
|-----------|-------|-----------------|--------------|
| Pulsar | Galaxies | Your reach swells with each sweep of its beam | A beam sweeping the stars around you |
| Magnetar | Galaxies | Gas clouds feed you faster | Field lines combing nearby gas toward you |
| Globular cluster | Galaxies | Sheds stars into your disk on every pass | A trail of stars behind it |
| Intermediate-mass black hole | Galaxies, groups | A slingshot kick on every close pass | Its own small shadow and ring |
| Satellite galaxy | Clusters and up | Stars stripped off it on every pass, as the Sagittarius Stream is torn from the Milky Way's dwarf | A tidal stream wrapping around you |

- No icons or timers: each effect is visible in what it does, and its orbit tightening is the countdown.
- Hold at most a few (a `MAX_COMPANIONS` around 3), so choosing which to keep is part of it.
- Rivals could hold them too, and swallowing a rival passes its companions to you, the way its disk does.
- An intermediate-mass black hole is a hole, so it takes a slot and counts against `MAX_HOLES` and `MAX_LENSES`.
- Companions are state that changes during play, so they go in `snapshot()`, and those that belong to a cell go in its delta. Where they appear comes from a new seeded stream per cell, `seedOf(UNIVERSE_SEED, ring, sector, 4)` or another unused index (1, 2 and 3 are taken, and −1 per ring), so existing layouts don't reshuffle.
- How you pull one in early is an open question: a key, steering into it, or boosting toward it.

### Smaller additions

Moved from improvements.md:

- **Slingshots.** Grazing a heavier hole's red ring without crossing it gives a kick of speed, or pays back some of the boost's cost, so the ring is something to play with as well as avoid. Its feedback is a flare along the ring and a whoosh, not a number.
- **Rivals with characters.** All of them run the same four modes (`think()`). The seven named ones could each bend it: one that waits in ambush beside a core, one that barely moves but pulls much harder, Sköll and Hati hunting as a pair (in Norse myth they chase the sun and the moon). Check the hunt inequality for any that changes pace or range. Their characters show in how they move and sound; their names only on the map and the look key.
- **Feeding streaks.** Holding the feeding meter full for a while widens your reach or strengthens your jets for as long as it lasts, and jets could push lighter rivals about. With the Eddington limit this becomes riding just under the cap. Show a streak through a brighter disk, longer jets and an extra layer in the music, with no meter of its own.

### A prologue (later, optional)

The game starts at a million suns, where a planet is a trillionth of your mass, so planets only make sense before that: as a black hole of a few suns left by a supernova in a star cluster, eating planets, gas and stars until you're the seed of a supermassive one. That's about six orders of magnitude more, ten more tiers or so, and a second hand-made stretch. It has to use its own seeded stream, apart from the opening's single `mulberry32(UNIVERSE_SEED)` stream, or it reshuffles every galaxy in the opening. Worth doing only once everything else here is in.

## Phase 2: the ending and cycles

### The eras

Reaching `UNIVERSE_MASS` (10²³ M☉) no longer ends the game; it starts the end. Time speeds up through the ages of the universe as astronomers describe them (Adams and Laughlin's five eras):

1. **The stars burn out.** Fields dim and redden to embers, using the fading that's already there. New cells stop holding stars.
2. **The universe becomes finite.** Dark energy speeds up the expansion, so anything beyond the cosmic event horizon (about 16 billion light-years away today) can never be reached. That's the real reason you can swallow everything: what's left is a fixed set of black holes within your horizon. The streamer stops building new cells, and the game places the last black holes around you: the rivals still about, plus the ones that ate everything else.
3. **The black hole era.** You hunt the last holes in near darkness, lit only by their disks, heard as much as seen. They merge with each other as you go, and they flee. This is the final challenge, so it needs its own tuning: they can't all be easy prey.

### Evaporation

With nothing left to eat, Hawking radiation, real at last, takes over. A black hole evaporates faster the smaller it gets, and hotter: something your mass would take around 10¹³⁶ years. Shown as a cinematic: the black shadow shrinks while a glow grows around it, the year counter races up through the powers of ten, and the end comes as a burst of light. Words are fine here; it's an end card, not play.

### The bounce

The burst becomes the first frame of a new universe. This rests on real, speculative theories: Lee Smolin's cosmological natural selection, where every black hole gives birth to a universe whose constants are those of its parent with small changes, and Nikodem Popławski's universes born inside black holes.

So each new **cycle** is a new seed with **mutated constants**:

- The bounce card offers a choice of three mutations, such as gravity a little stronger, more rivals, sparser stars, a hungrier Eddington limit, or a richer universe of companions. The ones you pick add up over the cycles.
- What carries over: the codex, records and goals, and the cycle count. Not mass.
- Every mutation has to keep the balance rules holding. Extend `test/config.test.js` to check them across each mutation's whole range, not just the defaults.
- The cycle's seed and mutations go in the checkpoint, and `fits()` has to know about them, since it checks the seed. Star counts feed the seeded streams and the deltas, so mutate how many stars are *drawn* or what they're worth, never how many are built.
- The opening is built in a worker from the seed, so the seed has to be passed in (the same work as seeded runs below).

### Records, goals and seeded runs

Moved from improvements.md:

- **Records and goals.** Your best time and peak mass, the time you reached each scale, and now cycles completed, kept in localStorage and shown on the end card beside this run's. Goals: swallow all seven of the opening's rivals, take Sagittarius A\*, win without boosting, finish a cycle, fill the codex. They stay on the end card and in the menu; a goal met during play earns at most the same brief note a checkpoint does. These become the store achievements in phase 5.
- **Seeded runs.** A seed in the address, or one for each day, gives a new universe to race through. `fits()` already turns away a checkpoint from another seed.

## Phase 3: names, facts and the codex

### Facts

Every named thing you can meet gets one true sentence, and a source:

- **The first time you meet it,** the sentence shows under its place name and fades with it. Once seen, it doesn't show again; remember it the way lessons are remembered.
- **The codex** is a tab in the settings menu (the logbook idea from improvements.md, grown): everything you've met and swallowed, with its fact, its real numbers and where you met it. Filling it is a goal.
- **On request:** the look key and the map show names; the codex holds the rest.
- **Keep it short:** one sentence, under 100 characters, so it can be read in passing and translated. A test can check every entry has a fact and a source, and that each fact fits.
- **Every fact must be true.** Players who know astronomy will notice a mistake. Put the source beside each entry in `names.js` (and wherever the opening's names live), and check each one before it ships.

### Names

The rivals keep their mythic names in the opening: they're characters, and every one is a devourer in its myth (Sköll and Hati chasing the sun and moon, Apep, Charybdis, Fenrir, Rahu who swallows the sun at an eclipse, and Bakunawa the moon-eater). Their codex facts can be about the myth. Past the opening, more real black holes can join the quasar list and the cores: Holmberg 15A\*, 3C 186 (a candidate for a black hole kicked out of its galaxy's center by a merger, which suits the kick above) and OJ 287 for a pair of cores. A prologue would bring stellar-mass ones such as Cygnus X-1 and Gaia BH3.

Draft facts, each to be checked against a source before use:

- **Sagittarius A\*:** about 4 million suns; the Event Horizon Telescope imaged it in 2022.
- **M87\*:** the first black hole ever imaged, in 2019, about 6.5 billion suns.
- **OJ 287:** thought to be two black holes; the smaller one plunges through the bigger one's disk, flaring about every 12 years.
- **TON 618:** one of the heaviest black holes known, estimated at tens of billions of suns.
- **Hoag's Object:** a nearly perfect ring of stars, with another ring galaxy visible through its gap.
- **Malin 1:** a giant, faint spiral found by chance in 1986.

## Phase 4: megastructures

The works of advanced civilizations, rare and placed by each cell's plan (a new seeded stream, as for companions), with what you destroy kept in the cell's delta. They're speculative, but grounded in real ideas, such as the Kardashev scale and searches for them, and the codex says so.

| Structure | What it does | How it shows |
|-----------|--------------|--------------|
| Dyson swarm | A star wrapped in collectors: worth far more than its light suggests | A dimmed star glowing deep red in infrared |
| Shkadov thruster | A stellar engine that moves its star: it **flees** you | A star with a bright one-sided mirror, drifting away |
| Penrose harvesters | Settle into orbit and live off your spin, until you eat them | A ring of glints around you; your spin draining |
| Dark galaxy | A whole galaxy wrapped by one civilization: dense and rich | A galaxy-shaped smudge of dull red |
| Beacons | Remnants that point onward | A faint pulse, the same rhythm at every scale |

- **A thread of story.** The beacons lead across the scales to the ending: the civilization that built them saw the end coming and tried to outlast it through the bounce. Tell it only through what you find; the codex can hold a line per remnant.
- **Cycles.** From the second cycle on, you could find remnants of your own last universe.
- **Real facts to pair with them:** Tabby's Star, whose odd dimming was once suggested to be a Dyson swarm and is now put down to dust; and a search of some 100,000 galaxies for civilizations using their whole galaxy's starlight, which found none clearly.

## Phase 5: store release

### Engine

Stay on the web stack (three.js and Vite), wrapped for each store, rather than porting to an engine such as Godot:

- **The slowness is on the GPU.** Most of a phone's work is fill rate from the additive points, plus the bloom and the lens pass (see [Phones](improvements.md#phones)). An engine draws the same points on the same GPU; drawing fewer, cheaper passes and a 30 fps cap are the fixes, and the Video tab's presets now do them. On the CPU, `update()` takes 4–6 ms at the median with the CPU throttled 4×, and V8 runs loops like `disk.update()` faster than GDScript would.
- **A port costs months and adds no gameplay.** About 6,000 lines, every custom shader (including the warp that has to match `warpToward()`), the audio rendered ahead, and the cell-building worker would all have to be rewritten and debugged again.
- **The web build is a channel.** A browser version on itch.io or the web game portals is a free demo. Engine web exports are larger and slower to start.
- **If limits show up,** step up within the web: move `disk.update()` and capture into WebAssembly or a worker, or move to three.js's WebGPU renderer, whose compute shaders could simulate the disk and stars on the GPU (Safari supports WebGPU from version 26). That rewrites the shaders, not the game.

What would change this: **consoles**, which web games can't easily reach, or profiling on a real mid-range phone after phase 0 showing a limit none of the above can lift. If consoles become a goal, decide before phase 1, while the game is still small.

### Builds

- **PC (Steam).** Electron, for a consistent Chromium and WebGL 2 everywhere. Not Tauri: it uses the system's web view, which on Linux and the Steam Deck is WebKitGTK, whose WebGL is weak. Steam needs gamepads, and the Steam Deck is a good fit for a game played with one stick and a trigger. Steam Cloud needs the saves written somewhere it can sync, not only IndexedDB.
- **Android.** Capacitor in the WebView or a Trusted Web Activity, with the manifest the web version already has, and the platform's own back-button event, keep-awake and haptics in place of the web's (see [improvements.md](improvements.md#phones-and-an-android-build)).
- **iOS.** Capacitor in WKWebView; Safari supports WebGL 2 from iOS 15. Test on real iPhones, since its WebGL performance differs from Chrome's.
- **Achievements** on Steam and Google Play from the goals in phase 2.

### Sessions

The climb from tier 0 to the end is long. On phones, make it work in short sittings: the scales become chapters with a clear arrival (the place name for a new scale already marks one), a checkpoint whenever the app goes to the background, and resuming paused.

### Before submitting

- **Accessibility.** Red and blue already differ in shape too (solid against dashed rings). Add sliders for the volumes, an option for less flashing, and text size for the codex.
- **Localization.** The play screen has almost no words, which makes it cheap; the codex is most of the text, so keep its strings in one place.
- **Privacy.** The game sends nothing anywhere, which keeps the stores' data-safety forms simple. Keep it that way, or know what changes if analytics or cloud saves are added.
- **Store assets.** A trailer (the lensing and the merger chirp do most of the work), capsule art, screenshots at each scale, and a short press kit.
- **Price.** Undecided. A single price suits this genre on PC; on phones, a free start with one unlock is the usual alternative. Ads during play would break everything in [Keeping it immersive](gameplay.md#keeping-it-immersive).

## Things to keep in mind throughout

- **Capacity limits.** Companions, the last black holes and harvesters can all add holes. Check `MAX_WARPS`, `MAX_LENSES` and `MAX_HOLES` (see [tuning.md](tuning.md)).
- **Seeded streams.** New things in a cell get their own `seedOf()` index; never draw from an existing stream, or every cell's layout changes. Rival timers and jets use `Math.random()` on purpose, and so can purely visual effects.
- **Checkpoints.** Every system that changes during play goes into `snapshot()` and, if it lives in a cell, its delta, with a `SAVE_VERSION` bump.
- **Docs.** gameplay.md describes the game as it is; move each item there as it's built, and out of this page.
