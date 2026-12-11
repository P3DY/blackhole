// A smoke test: runs the game headless in Chromium (WebGL in software, so slow but real) at a few scales, steers
// it with the keyboard for a while, opens the map, pauses, retries, and fails on any page error or an empty canvas. Each tier is
// driven on one of the Video tab's presets in turn (with the 30 fps cap on for Low), and the star fields have to
// light the screen on every preset at every tier. Then it saves
// a checkpoint, reloads, and checks the game carries on from exactly what was saved, then does the same for what
// hiding the page stores. Last, on an emulated touch
// screen, it checks the web manifest and its icons, the pause when the page is hidden and the back button. It plays with `?profile`, and
// prints how long each step of the frame took during the drive (see profile.js). Headless Chromium draws WebGL in
// software, so `render` means little, but the game's own steps are timed for real.
//
//   npm run smoke              every tier in TIERS, 10 s each
//   npm run smoke -- 0 12      just these tiers
//
// With SMOKE_SHOTS set to a folder, it also saves a screenshot of each tier there, after the drive (CI keeps them
// with each run, so a change can be looked at without playing it).
//
// Needs Playwright and its Chromium (`npx playwright install chromium`), which aren't dependencies of the game.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createServer } from 'vite';

const TIERS = process.argv.slice(2).map(Number);
if (TIERS.length === 0) TIERS.push(0, 4, 10, 20);
const SECONDS = 10;
const PRESETS = ['high', 'medium', 'low']; // the Video tab's
// The least share of High's light the fields keep on a lighter preset, which brightens the stars it draws to make
// up for the rest. They keep 0.7 to 0.95 of it, short of 1 since the canvas clips the brightest at white; without
// the brightening, Low would keep about its `stars`, 0.45.
const MIN_GLOW = 0.6;
const MIN_LIT = 0.5; // percent of pixels the star fields light on their own, on High (scaled by `stars` on the others)
const SHOTS = process.env.SMOKE_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  // A copy installed globally can still be found through NODE_PATH, which only require() reads.
  try {
    ({ chromium } = createRequire(import.meta.url)('playwright'));
  } catch {
    // none at all
  }
}
if (!chromium) {
  console.error('The smoke test needs Playwright: npm install --no-save playwright && npx playwright install chromium');
  process.exit(2);
}

// On 127.0.0.1 rather than "localhost", which can resolve to ::1 for the server and 127.0.0.1 for the browser.
const server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls.local[0];
const { CAMERA_DISTANCE, QUALITY } = await server.ssrLoadModule('/src/config.js');
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let failed = false;

try {
  for (const [index, tier] of TIERS.entries()) {
    const preset = PRESETS[index % PRESETS.length];
    const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    // The Video tab's adapting off, as in docs/improvements.md's measurements: drawn in software, every frame is
    // slow, so it would keep resizing the canvas, and those stalls would swamp every other step's numbers. And a
    // preset picked, so the first launch doesn't pick one itself from frames drawn in software.
    await page.addInitScript((preset) => {
      localStorage.setItem('black-hole:no-adapt', '1');
      localStorage.setItem('black-hole:quality', preset);
      localStorage.setItem('black-hole:cap', preset === 'low' ? '1' : '0');
    }, preset);

    await page.goto(`${url}?profile${tier > 0 ? `&tier=${tier}` : ''}`);
    await page.waitForFunction(() => window.blackHole?.renderer.info.render.frame > 10, null, { timeout: 60000 });

    // Whether the star fields draw, from where the game starts you, once the cells around you have arrived
    // (slowly, in development) and before the drive takes you anywhere. The scene is drawn straight to the canvas
    // twice, with the fields and without them, and the fields have to light a share of the pixels themselves. So
    // a field shader that runs but draws nothing (as when an attribute format breaks it) fails, which a check of
    // the whole picture can miss: the disks, bloom and backdrop light it anyway. It's checked on every preset (a
    // lighter one draws fewer stars, brighter), ending on the one this tier is driven on.
    await page.waitForTimeout(3000);
    const lit = {};
    for (const each of [...PRESETS.filter((other) => other !== preset), preset]) {
      await page.evaluate((each) => window.blackHole.debug.quality(each), each);
      await page.waitForTimeout(300);
      lit[each] = await fieldLight(page);
    }
    if ((await page.evaluate(() => window.blackHole.debug.quality())) !== preset) errors.push(`the preset didn't go back to ${preset}`);
    for (const [each, { share }] of Object.entries(lit)) {
      const least = MIN_LIT * QUALITY[each].stars;
      if (!(share > least)) errors.push(`on ${each}, the star fields light ${share.toFixed(2)}% of the pixels, expected over ${least.toFixed(2)}%`);
      const glow = lit[each].light / lit.high.light;
      if (!(glow > MIN_GLOW)) errors.push(`on ${each}, the star fields give ${glow.toFixed(2)} of High's light, expected over ${MIN_GLOW}`);
    }

    // Drift around, boosting now and then, turning as we go, timing each frame from here on. Two mergers on the way,
    // one beside you and one further off, so their ripples run through the lens pass while it's timed.
    await page.evaluate(() => window.blackHole.debug.profiler.reset());
    await page.evaluate(() => (window.blackHole.debug.merge(1), window.blackHole.debug.merge(0.2, 6)));
    const keys = ['KeyW', 'KeyA', 'KeyD', 'KeyS'];
    const end = Date.now() + SECONDS * 1000;
    for (let i = 0; Date.now() < end; i++) {
      const key = keys[i % keys.length];
      if (i % 3 === 0) await page.keyboard.down('Shift');
      await page.keyboard.down(key);
      await page.waitForTimeout(700);
      await page.keyboard.up(key);
      await page.keyboard.up('Shift');
    }

    // Zoom out with the wheel, then hold the look key long enough to open the map, drifting meanwhile: the camera has
    // to pull out and up, then glide back to that zoom once it's let go. Then two taps of the look key glide it to
    // the default view. Timed with the rest. Each glide is waited for rather than timed: in software WebGL on CI, a
    // frame can take a third of a second, and each counts for at most 0.1 s (see main.js).
    const view = () => page.evaluate(() => window.blackHole.debug.camera());
    const until = (test) =>
      page.waitForFunction(test, null, { timeout: 30000, polling: 100 }).then(
        () => true,
        () => false,
      );
    await page.mouse.move(480, 300); // over you, so the cursor doesn't steer
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(1000);
    const zoomed = await view();
    await page.keyboard.down('KeyW');
    await page.keyboard.down('Tab');
    const opened = await until(() => window.blackHole.debug.camera().distance > 60);
    const open = await view();
    await page.keyboard.up('Tab');
    await until(() => !window.blackHole.debug.camera().map);
    await page.keyboard.up('KeyW');
    const back = await view();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await until(() => window.blackHole.debug.camera().map);
    await until(() => !window.blackHole.debug.camera().map);
    const reset = await view();
    if (!(opened && open.map && open.elevation > 1.1)) errors.push(`the map didn't open: ${JSON.stringify(open)}`);
    if (!(zoomed.distance > CAMERA_DISTANCE + 1)) errors.push(`the wheel didn't zoom out: ${JSON.stringify(zoomed)}`);
    if (back.map || Math.abs(back.distance / zoomed.distance - 1) > 0.02) {
      errors.push(`the camera didn't come back from the map to ${zoomed.distance.toFixed(2)}: ${JSON.stringify(back)}`);
    }
    if (reset.map || Math.abs(reset.distance - CAMERA_DISTANCE) > 0.05) errors.push(`a double tap didn't reset the camera: ${JSON.stringify(reset)}`);

    const profile = await page.evaluate(() => window.blackHole.profile);
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `tier-${tier}.png`) });

    // Pause and carry on, then hold R long enough to retry.
    const frames = () => page.evaluate(() => window.blackHole.renderer.info.render.frame);
    await page.keyboard.press('KeyP');
    await page.waitForTimeout(500);
    await page.keyboard.press('KeyP');
    await page.keyboard.down('KeyR');
    await page.waitForTimeout(1500);
    await page.keyboard.up('KeyR');
    const before = await frames();
    await page.waitForTimeout(1500);
    const after = await frames();
    if (after <= before) errors.push(`no frames drawn after the retry (${before} → ${after})`);

    const shares = PRESETS.map((each) => `${lit[each].share.toFixed(2)}% on ${each}`).join(', ');
    const glow = PRESETS.map((each) => `${each} ${(lit[each].light / lit.high.light).toFixed(2)}`).join(', ');
    console.log(`tier ${tier} on ${preset}${preset === 'low' ? ' at 30 fps' : ''}: ${errors.length === 0 ? 'ok' : 'FAILED'} (${after} frames)`);
    console.log(`  the fields light ${shares}; their light against High's: ${glow}`);
    for (const error of errors) console.log(`  ${error}`);
    printProfile(profile);
    failed ||= errors.length > 0;
    await page.close();
  }

  // A checkpoint survives a reload: save one partway through a run, reload, and compare.
  {
    const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    const started = () => page.waitForFunction(() => window.blackHole?.renderer.info.render.frame > 10, null, { timeout: 60000 });

    await page.goto(url);
    await started();
    if ((await page.evaluate(() => window.blackHole.debug.resumed)) !== null) errors.push('a fresh page carried on from a checkpoint');
    await page.keyboard.down('KeyW');
    await page.keyboard.down('Shift');
    await page.waitForTimeout(3000);
    await page.keyboard.up('Shift');
    await page.keyboard.up('KeyW');
    // Boosting has burned whatever spin you had, so give you some for the checkpoint to keep.
    await page.evaluate(() => window.blackHole.debug.spin(0.6));
    const saved = await page.evaluate(() => window.blackHole.debug.save());
    await page.reload();
    await started();
    const back = await page.evaluate(() => window.blackHole.debug.resumed);
    errors.push(...compare(saved, back));

    // Hiding the page stores where you are, and the next visit carries on from there rather than the checkpoint.
    // Long enough in game time (which runs slow headless) for leave() to store it, CHECKPOINT.leaveGap being 2 s, and
    // at a moment when it's safe, since it stores nothing otherwise.
    await page.keyboard.down('KeyD');
    await page.keyboard.down('KeyW');
    await page.waitForFunction((time) => window.blackHole.debug.safe().time > time + 3, saved.stats.time, { timeout: 30000 });
    await page.keyboard.up('KeyW');
    await page.keyboard.up('KeyD');
    await page
      .waitForFunction(() => window.blackHole.debug.safe().leavable, null, { timeout: 30000 })
      .catch(() => errors.push('it never became safe to store where you are'));
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const left = await page.evaluate(() => window.blackHole.debug.left());
    if (!left) errors.push('hiding the page stored nothing');
    else if (left.stats.time < saved.stats.time + 2) errors.push(`hiding the page stored the game at ${left.stats.time} s, not after ${saved.stats.time} s`);
    await page.reload();
    await started();
    if (left) errors.push(...compare(left, await page.evaluate(() => window.blackHole.debug.resumed)));

    console.log(
      `reload: ${errors.length === 0 ? 'ok' : 'FAILED'} (${saved.stats.stars} stars eaten, ${saved.disk[0]} in disks; ` +
        `${left?.stats.stars ?? '?'} and ${left?.disk[0] ?? '?'} when the page was hidden)`,
    );
    for (const error of errors) console.log(`  ${error}`);
    failed ||= errors.length > 0;
    await page.close();
  }

  // Behaving like a phone app, on an emulated touch screen: the manifest and its icons load, the Game tab offers to
  // add the game to the home screen, hiding the page pauses and a tap carries on, and the back button opens the menu and closes it without leaving the page.
  {
    const context = await browser.newContext({ viewport: { width: 412, height: 780 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    await page.goto(url);
    await page.waitForFunction(() => window.blackHole?.renderer.info.render.frame > 10, null, { timeout: 60000 });

    errors.push(...(await page.evaluate(checkManifest)));
    if (!(await page.evaluate(() => matchMedia('(any-pointer: coarse)').matches))) errors.push("the touch screen wasn't emulated");
    // Headless Chromium offers no install, so the Game tab's button says how to do it from the browser's menu.
    const install = await page.evaluate(() => [...document.querySelectorAll('.bh-action')].find((button) => /home screen/.test(button.textContent))?.hidden);
    if (install !== false) errors.push("the Game tab has no button to add the game to the home screen");

    const shown = (selector) => page.evaluate((selector) => !document.querySelector(selector).hidden, selector);
    const tap = async () => {
      await page.touchscreen.tap(206, 600);
      await page.waitForTimeout(300);
    };
    const hide = (hidden) =>
      page.evaluate((hidden) => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
        document.dispatchEvent(new Event('visibilitychange'));
      }, hidden);

    // Two taps leave two history entries for the back button to use up.
    await tap();
    await tap();
    await page.waitForTimeout(500);
    const awake = await page.evaluate(() => window.blackHole.debug.awake());

    await hide(true);
    await page.waitForTimeout(300);
    await hide(false);
    await page.waitForTimeout(300);
    const note = await page.evaluate(() => document.querySelector('.bh-status small').textContent);
    if (!(await shown('.bh-status'))) errors.push("hiding the page didn't pause");
    else if (!note.includes('tap')) errors.push(`the pause doesn't say to tap: "${note}"`);
    await tap();
    if (await shown('.bh-status')) errors.push("a tap didn't carry on");

    const address = page.url();
    await page.evaluate(() => history.back());
    await page.waitForTimeout(300);
    if (!(await shown('.bh-panel'))) errors.push("back didn't open the menu");
    await page.evaluate(() => history.back());
    await page.waitForTimeout(300);
    if (await shown('.bh-panel')) errors.push("back didn't close the menu");
    const frames = () => page.evaluate(() => window.blackHole?.renderer.info.render.frame ?? -1);
    const before = await frames();
    await page.waitForTimeout(500);
    if (page.url() !== address || (await frames()) <= before) errors.push('back left the game');

    console.log(`phone: ${errors.length === 0 ? 'ok' : 'FAILED'} (wake lock ${awake ? 'held' : 'not held'})`);
    for (const error of errors) console.log(`  ${error}`);
    failed ||= errors.length > 0;
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);

// In the page: what's wrong with the web manifest, which a phone needs to install the game. It has to load, open
// full-screen, and have PNG icons at 192 and 512 pixels, one of them maskable, that all load.
async function checkManifest() {
  const errors = [];
  const link = document.querySelector('link[rel="manifest"]');
  if (!link) return ['no web manifest'];
  const response = await fetch(link.href);
  if (!response.ok) return [`the web manifest didn't load (${response.status})`];
  const manifest = await response.json();
  if (manifest.display !== 'fullscreen') errors.push(`the manifest's display is ${manifest.display}`);
  const icons = manifest.icons ?? [];
  for (const size of ['192x192', '512x512']) if (!icons.some((icon) => icon.sizes === size)) errors.push(`no ${size} icon`);
  if (!icons.some((icon) => icon.purpose?.includes('maskable'))) errors.push('no maskable icon');
  for (const icon of icons) {
    const image = await fetch(new URL(icon.src, response.url));
    const type = image.headers.get('content-type');
    if (!image.ok || type !== 'image/png') errors.push(`the icon ${icon.src} didn't load (${image.status}, ${type})`);
  }
  return errors;
}

// Each step's median, 95th and 99th percentile in milliseconds, and its share of the slowest 5% of frames.
function printProfile(profile) {
  if (typeof profile !== 'object' || !profile.total) return console.log(`  no profile: ${JSON.stringify(profile)}`);
  const ms = (value) => value.toFixed(2).padStart(7);
  console.log(`  ${'step'.padEnd(8)} ${'median'.padStart(7)} ${'p95'.padStart(7)} ${'p99'.padStart(7)}  slowest 5%`);
  for (const [name, { median, p95, p99, slow }] of Object.entries(profile)) {
    console.log(`  ${name.padEnd(8)} ${ms(median)} ${ms(p95)} ${ms(p99)}  ${String(slow).padStart(4)}%`);
  }
}

// What differs between a checkpoint as saved and the game straight after restoring it, both as described by
// summarize() in save.js. A core the streamer hasn't built again (or a new one it has) doesn't count, since which
// cells are around you depends on more than where you are.
function compare(saved, back) {
  if (!back) return ['the reloaded page did not carry on from the checkpoint'];
  const errors = [];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const key of ['fields', 'cosmos', 'disk', 'stats', 'visited', 'won']) {
    if (!same(saved[key], back[key])) errors.push(`${key} differ: saved ${JSON.stringify(saved[key])}, back ${JSON.stringify(back[key])}`.slice(0, 400));
  }
  const holes = new Map(saved.holes.map((hole) => [hole[0], hole]));
  for (const hole of back.holes) {
    const was = holes.get(hole[0]);
    if (was ? !same(was, hole) : !hole[0].startsWith('core:')) errors.push(`hole ${hole[0]}: saved ${JSON.stringify(was)}, back ${JSON.stringify(hole)}`);
    holes.delete(hole[0]);
  }
  for (const key of holes.keys()) if (!key.startsWith('core:')) errors.push(`hole ${key} did not come back`);
  return errors;
}

// What the star fields add to the picture on their own: `share`, the percent of the canvas's pixels they light,
// and `light`, the linear light they add over every pixel's channels (clipped at white, so it reads a little low
// for fewer, brighter stars). The scene is drawn straight to the canvas twice, with the fields and without them.
function fieldLight(page) {
  return page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => {
    const { renderer, scene, camera } = window.blackHole;
    const canvas = renderer.domElement;
    const probe = document.createElement('canvas');
    probe.width = canvas.width;
    probe.height = canvas.height;
    const context = probe.getContext('2d');
    const linear = Array.from({ length: 256 }, (_, byte) => {
      const value = byte / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    const share = () => {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      context.clearRect(0, 0, probe.width, probe.height);
      context.drawImage(canvas, 0, 0);
      const { data } = context.getImageData(0, 0, probe.width, probe.height);
      let count = 0;
      let light = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] + data[i + 1] + data[i + 2] > 60) count++;
        light += linear[data[i]] + linear[data[i + 1]] + linear[data[i + 2]];
      }
      return { share: (100 * count) / (probe.width * probe.height), light };
    };
    const fields = scene.children.filter((object) => object.isPoints && object.geometry.attributes.aAlive && object.visible);
    const all = share();
    for (const field of fields) field.visible = false;
    const without = share();
    for (const field of fields) field.visible = true;
    resolve({ share: all.share - without.share, light: all.light - without.light });
  })));
}
