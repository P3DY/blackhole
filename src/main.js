import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PLAYTEST } from './config.js';
import { createGame } from './game.js';
import { loadOpening } from './opening.js';
import './style.css';

const { clamp } = THREE.MathUtils;
// Milliseconds a frame can come early and still be drawn under the frame cap.
const CAP_SLACK = 4;

// No antialiasing: the game draws everything into the post-processing chain's own buffers, which don't use it,
// so it would only cost memory and bandwidth for the final full-screen copy. three.js needs WebGL 2, and without
// it the page would otherwise stay blank. The Video tab sets the pixel ratio from here on.
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: false });
} catch (error) {
  const message = document.createElement('div');
  message.className = 'no-webgl';
  message.innerHTML =
    '<h1>Black Hole</h1><p>This game needs WebGL 2, which this browser can’t give it. It may be turned off, or the graphics driver may be blocked. An up-to-date Chrome, Firefox, Edge or Safari should run it.</p>';
  document.querySelector('.loading')?.remove();
  document.querySelector('#app').append(message);
  throw error;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.querySelector('#app').appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 5000);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// The loading screen is in index.html, so it shows while this script loads too. It stays until the first frame
// has been drawn, since uploading the opening's stars to the GPU takes a moment of its own.
const loading = document.querySelector('.loading');

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// The opening's stars are built in a worker first (see opening.js), so the page doesn't freeze while it loads.
loadOpening().then((opening) => {
  const game = createGame({ renderer, camera, controls, opening });

  // For poking at from the console while developing (renderer.info, the scene's fields, the camera), and for the
  // smoke test (`debug`, see game.js). Also in a pull request's preview (see PLAYTEST in config.js).
  // With `?profile`, `blackHole.profile` sums up how long each step of the frame took (see profile.js).
  if (PLAYTEST) {
    window.blackHole = {
      renderer,
      camera,
      scene: game.scene,
      debug: game.debug,
      get profile() {
        return game.debug.profiler?.summary() ?? 'Add ?profile to the address to time the frame.';
      },
    };
  }

  let elapsed = 0;
  let lastTime = performance.now();
  let drawn = false;
  let due = 0; // when the next frame is due, under the frame cap

  renderer.setAnimationLoop((now) => {
    // With the Video tab's frame cap, skip the screen's frames that come before the next one is due, with a little
    // slack for their jitter: every other one at 60 Hz, three in four at 120, and two or three at 72 or 75 Hz, so
    // it averages the cap on any screen. A late frame is made up for on the next one, but a slow stretch isn't made
    // up for with a burst. Delta stays measured from the last frame drawn.
    const least = game.frameTime * 1000;
    if (least > 0) {
      if (now < due - CAP_SLACK) return;
      due = Math.max(due, now - least) + least;
    }

    // Clamp delta so switching tabs doesn't make everything jump forward. The first frame's timestamp can come
    // before `lastTime`, so it's never allowed below zero either.
    const delta = clamp((now - lastTime) / 1000, 0, 0.1);
    lastTime = now;
    elapsed += delta;

    controls.update();
    game.update(elapsed, delta);
    game.render(delta);

    if (!drawn) {
      drawn = true;
      loading?.classList.add('done');
      setTimeout(() => loading?.remove(), 1000);
    }
  });
});
