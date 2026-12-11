import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { EINSTEIN, MAX_HOLES, MAX_LENSES, MAX_RIPPLES, MERGER } from './config.js';
import { lensFragmentShader, passVertexShader } from './shaders.js';

// The post-processing chain the scene is drawn through: the lens pass, which bends light around the black holes
// and draws their shadows and photon rings, then bloom, then the output's color conversion (see "Rendering
// pipeline" in docs/architecture.md). `drawSize` is the game's Vector2 of the drawing buffer's size in CSS pixels,
// which it keeps up to date; fit() is told when that or the pixel ratio changes.
export function createPost({ renderer, scene, camera, drawSize }) {
  let pixelRatio = renderer.getPixelRatio();

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  const lensPass = new ShaderPass(
    new THREE.ShaderMaterial({
      vertexShader: passVertexShader,
      fragmentShader: lensFragmentShader,
      uniforms: {
        tDiffuse: { value: null },
        uLenses: { value: Array.from({ length: MAX_LENSES }, () => new THREE.Vector4()) },
        uTints: { value: Array.from({ length: MAX_LENSES }, () => new THREE.Color()) },
        uSpins: { value: Array.from({ length: MAX_LENSES }, () => new THREE.Vector3()) },
        uLensCount: { value: 0 },
        uAspect: { value: 1 },
        uPixel: { value: 0.001 },
        uRipples: { value: Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4()) },
        uBends: { value: new Array(MAX_RIPPLES).fill(0) },
        uRippleCount: { value: 0 },
      },
    }),
  );
  composer.addPass(lensPass);

  const bloomPass = new UnrealBloomPass(drawSize.clone(), 0.75, 0.4, 0.55);
  composer.addPass(bloomPass);
  // The bloom can run at a share of the draw size (the Video tab's preset). Each halving blurs one mip fewer, and
  // each mip takes the weight of the one a level wider than it, since at half size mip i is as wide on screen as
  // mip i + 1 at full size. The mips left out are tinted black, as the composite shader always reads all five.
  const bloomMips = bloomPass.nMips;
  const bloomFactors = [...bloomPass.compositeMaterial.uniforms.bloomFactors.value];
  const setBloomSize = bloomPass.setSize.bind(bloomPass);
  let bloomScale = 1;
  bloomPass.setSize = (width, height) => setBloomSize(Math.max(1, width * bloomScale), Math.max(1, height * bloomScale));
  function sizeBloom(scale) {
    bloomScale = scale;
    const skip = Math.round(Math.log2(1 / scale));
    bloomPass.nMips = bloomMips - skip;
    bloomPass.compositeMaterial.uniforms.bloomFactors.value = bloomFactors.map((_, i) => bloomFactors[i + skip] ?? 0);
    bloomPass.bloomTintColors.forEach((tint, i) => tint.setScalar(i < bloomPass.nMips ? 1 : 0));
    bloomPass.setSize(drawSize.x * pixelRatio, drawSize.y * pixelRatio);
  }
  let lensCap = MAX_LENSES; // how many black holes the lens pass draws (the Video tab's preset)
  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  // --- Lenses ---

  const lenses = lensPass.uniforms.uLenses.value;
  const tints = lensPass.uniforms.uTints.value;
  const spins = lensPass.uniforms.uSpins.value;
  const projected = new THREE.Vector3();
  const turning = new THREE.Vector3();
  const tanHalfFov = () => Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  // The black holes this frame that are big enough on screen to bend light.
  const candidates = Array.from({ length: MAX_HOLES }, () => ({ u: 0, v: 0, radius: 0, brightness: 0, tint: null, sx: 0, sy: 0, spin: 0 }));
  let candidateCount = 0;

  // Notes a black hole for the lens pass, if it's big enough on screen to matter. A spinning one also gets the way to
  // the side of it turning toward the camera on screen, and its spin as seen from there: all of it edge-on, none from
  // straight above, where a real one's shadow is round.
  function addLens(position, shadow, brightness, tint, spin) {
    if (shadow <= 0) return;

    projected.copy(position).applyMatrix4(camera.matrixWorldInverse);
    const depth = -projected.z;
    if (depth <= camera.near) return;

    const radius = (0.5 * shadow) / (depth * tanHalfFov()); // fraction of screen height
    if (radius * drawSize.y < 0.4) return;

    projected.applyMatrix4(camera.projectionMatrix);
    const u = projected.x * 0.5 + 0.5;
    const v = projected.y * 0.5 + 0.5;
    const margin = radius * EINSTEIN * 14; // where its deflection fades out
    if (u < -margin / camera.aspect || u > 1 + margin / camera.aspect || v < -margin || v > 1 + margin) return;

    let sx = 0;
    let sy = 0;
    let seen = 0;
    const hx = camera.position.x - position.x;
    const hz = camera.position.z - position.z;
    const level = Math.hypot(hx, hz);
    if (spin > 0 && level > 0) {
      // Disks turn the way disk.js turns them, so the side moving toward the camera is (−hz, hx) from the middle.
      turning.set(position.x - (hz / level) * shadow, position.y, position.z + (hx / level) * shadow);
      turning.applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
      sx = (turning.x - projected.x) * camera.aspect;
      sy = turning.y - projected.y;
      const length = Math.hypot(sx, sy);
      if (length > 0) {
        sx /= length;
        sy /= length;
        seen = spin * (level / Math.hypot(level, camera.position.y - position.y));
      }
    }

    Object.assign(candidates[candidateCount++], { u, v, radius, brightness, tint, sx, sy, spin: seen });
  }

  // Hands the noted black holes to the lens pass: the biggest on screen, if there are more than it can draw.
  function writeLenses() {
    let chosen = candidates;
    if (candidateCount > lensCap) chosen = candidates.slice(0, candidateCount).sort((a, b) => b.radius - a.radius);
    const count = Math.min(candidateCount, lensCap);
    for (let i = 0; i < count; i++) {
      const { u, v, radius, brightness, tint, sx, sy, spin } = chosen[i];
      tints[i].copy(tint);
      spins[i].set(sx, sy, spin);
      lenses[i].set(u, v, radius, brightness);
    }
    lensPass.uniforms.uLensCount.value = count;
  }

  // --- Ripples ---

  // The mergers whose gravitational waves are still running out: where each happened, the merged hole's shadow
  // radius then, its strength (0..1) and its age in game seconds. Oldest first.
  const ripples = [];

  // Ages the ripples by `delta` and hands those still running to the lens pass. Each spreads at its own size in
  // the world, so a merger further from the camera draws a smaller ripple.
  function writeRipples(delta) {
    for (const ripple of ripples) ripple.age += delta;
    while (ripples.length && ripples[0].age >= MERGER.life) ripples.shift();
    const uniforms = lensPass.uniforms;
    let count = 0;
    for (const { position, size, strength, age } of ripples) {
      projected.copy(position).applyMatrix4(camera.matrixWorldInverse);
      const depth = -projected.z;
      if (depth <= camera.near) continue;
      const scale = 1 / (2 * depth * tanHalfFov()); // world units → fractions of screen height
      projected.applyMatrix4(camera.projectionMatrix);
      const width = MERGER.width * size * scale;
      const fade = (1 - age / MERGER.life) ** 2;
      uniforms.uRipples.value[count].set(projected.x * 0.5 + 0.5, projected.y * 0.5 + 0.5, MERGER.speed * size * age * scale, width);
      uniforms.uBends.value[count] = MERGER.bend * width * strength * fade * Math.min(1, age * 8); // eased in
      count++;
    }
    uniforms.uRippleCount.value = count;
  }

  return {
    // Follows a new drawing buffer size (already in `drawSize`) or pixel ratio.
    fit(ratio) {
      pixelRatio = ratio;
      composer.setPixelRatio(ratio);
      composer.setSize(drawSize.x, drawSize.y);
    },

    // The Video tab's preset: the bloom's share of the draw size, and how many black holes are lensed.
    setPreset({ bloom, lenses: cap }) {
      lensCap = Math.min(cap, MAX_LENSES);
      sizeBloom(bloom);
    },

    setBloom(on) {
      bloomPass.enabled = on;
    },

    // A merger at `position` sends out a ripple, `size` being the merged hole's shadow radius and `strength` how
    // strong it is (0..1).
    ripple(position, size, strength) {
      if (ripples.length >= MAX_RIPPLES) ripples.shift();
      ripples.push({ position: position.clone(), size, strength, age: 0 });
    },

    clearRipples() {
      ripples.length = 0;
    },

    // Writes this frame's lenses from `holes`, with the camera already placed: every black hole that isn't gone
    // and is big enough on screen, its photon ring brightened by its appetite (`player`'s a little more), and its
    // shadow and ring drawn lopsided by its spin. Then
    // the ripples, `delta` seconds of game time on.
    drawLenses(holes, player, delta) {
      candidateCount = 0;
      lensPass.uniforms.uAspect.value = camera.aspect;
      lensPass.uniforms.uPixel.value = 1 / (drawSize.y * pixelRatio);
      for (const hole of holes) {
        if (hole.state === 'gone') continue;
        const brightness = hole.kind === 'core' ? 0.35 : (hole === player ? 0.5 : 0.4) + 2 * hole.appetite;
        addLens(hole.position, hole.size, brightness, hole.tint, hole.spin);
      }
      writeLenses();
      writeRipples(delta);
    },

    // Compiles every shader in the scene, hidden objects included, with the composer's buffer bound, since the
    // scene is drawn into that rather than the screen, and the shaders for each differ.
    compile() {
      renderer.setRenderTarget(composer.renderTarget1);
      renderer.compile(scene, camera);
      renderer.setRenderTarget(null);
    },

    render(delta) {
      composer.render(delta);
    },

    dispose() {
      lensPass.dispose();
      bloomPass.dispose();
      outputPass.dispose();
      composer.dispose();
    },
  };
}
