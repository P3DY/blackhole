import { BEAMING, EDDINGTON, EINSTEIN, MAX_HOLES, MAX_LENSES, MAX_RIPPLES, MAX_WARPS, MERGER, REACH, SPIN, TIDE, WARP } from './config.js';

const glsl = (value) => value.toFixed(4);

// Soft round point: bright core fading out to the edge of the sprite. Shared by every particle system.
export const starFragmentShader = /* glsl */ `
  varying vec3 vColor;

  void main() {
    float strength = 1.0 - smoothstep(0.0, 0.5, length(gl_PointCoord - 0.5));
    strength = pow(strength, 3.0);

    gl_FragColor = vec4(vColor * strength, 1.0);
    #include <colorspace_fragment>
  }
`;

// Accretion disks: soft round points like the stars', or for a star torn apart by the tide, a line of that width
// with a soft end each side of the middle, tapering toward them.
export const diskFragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying vec2 vAxis;
  varying float vRadius;
  varying float vSpan;

  void main() {
    vec2 p = (gl_PointCoord - 0.5) * vSpan;
    float along = clamp(dot(p, vAxis) / max(dot(vAxis, vAxis), 1e-6), -1.0, 1.0);
    float strength = 1.0 - smoothstep(0.0, vRadius, length(p - vAxis * along));
    strength = pow(strength, 3.0) * (1.0 - 0.7 * along * along);

    gl_FragColor = vec4(vColor * strength, 1.0);
    #include <colorspace_fragment>
  }
`;

// Star fields: twinkling, size-attenuated points, plus the gravity warp and a flag for stars that have been captured.
export const fieldVertexShader = /* glsl */ `
  #define MAX_WARPS ${MAX_WARPS}

  uniform float uTime;
  uniform float uSize;
  uniform vec4 uWarps[MAX_WARPS]; // xyz: a roaming black hole · w: its reach
  uniform int uWarpCount;
  uniform float uFade; // this field's own: 1, dimming to 0 as you outgrow it
  uniform float uDensity; // the share of stars drawn: 1, or less on a lighter preset (QUALITY in config.js)

  attribute vec3 aColor;
  attribute float aScale;
  attribute float aPhase;
  attribute float aAlive;

  varying vec3 vColor;

  // A number in [0, 1) for each star, from its index in the field, so the same stars are drawn every frame.
  float keep(uint x) {
    x ^= x >> 16u;
    x *= 0x7feb352du;
    x ^= x >> 15u;
    x *= 0x846ca68bu;
    x ^= x >> 16u;
    return float(x >> 8u) / 16777216.0;
  }

  void main() {
    // Captured stars live on in an accretion disk; here they're moved outside the clip volume. On a lighter
    // preset, so are all but a share of the rest, and those are brightened to make up.
    if (aAlive < 0.5 || (uDensity < 1.0 && keep(uint(gl_VertexID)) >= uDensity)) {
      gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vColor = vec3(0.0);
      return;
    }

    vec4 world = modelMatrix * vec4(position, 1.0);

    // Gravity warp, mirrored by warpToward() in JS: within reach of a black hole, stars are drawn pulled
    // toward it and swirled around it, easing off to nothing at ${WARP.outer}× reach.
    float glow = 0.0;
    for (int i = 0; i < MAX_WARPS; i++) {
      if (i >= uWarpCount) break;
      vec4 hole = uWarps[i];
      vec3 rel = world.xyz - hole.xyz;
      float pull = 1.0 - smoothstep(hole.w, hole.w * ${glsl(WARP.outer)}, length(rel.xz));
      if (pull <= 0.0) continue;

      float angle = ${glsl(WARP.twist)} * pull;
      float c = cos(angle);
      float s = sin(angle);
      rel.xz = vec2(rel.x * c + rel.z * s, -rel.x * s + rel.z * c) * (1.0 - ${glsl(WARP.shrink)} * pull);
      rel.y *= 1.0 - ${glsl(WARP.flatten)} * pull;
      world.xyz = hole.xyz + rel;
      glow = max(glow, pull);
    }

    vec4 view = viewMatrix * world;
    gl_Position = projectionMatrix * view;

    float twinkle = 0.55 + 0.45 * sin(uTime * 2.5 + aPhase);
    float size = uSize * aScale * twinkle / -view.z;

    // Points smaller than a pixel flicker as they move, so draw them one pixel wide and dimmer instead.
    gl_PointSize = max(size, 1.0);
    vColor = aColor * (0.6 + 0.4 * twinkle) * min(size, 1.0) * (1.0 + glow) * uFade / uDensity;
  }
`;

// Accretion disks. Positions are in world space, simulated on the CPU. Each particle knows which black hole it orbits.
export const diskVertexShader = /* glsl */ `
  uniform float uSize;
  uniform vec4 uHoles[${MAX_HOLES}]; // by slot · xyz: a black hole · w: its shadow radius
  uniform float uTime; // the disk's clock (game seconds)
  uniform vec2 uScreen; // the drawing buffer's size in pixels
  uniform float uMost; // the longest a stream is drawn, in pixels

  attribute vec3 aColor;
  attribute float aScale;
  attribute float aSlot; // the slot of the black hole this particle orbits
  attribute float aWind; // seconds it has left in the Eddington wind, minus those left settling back from it, or 0
  attribute float aTorn; // when its black hole's tide tore it apart, on the disk's clock, or -1 while it's whole
  attribute vec2 aMotion; // how it moved relative to its black hole in its last step (x, z)

  varying vec3 vColor;
  varying vec2 vAxis; // half the stream it's drawn as, in pixels from the sprite's middle (y down), or 0 for a dot
  varying float vRadius; // how wide it's drawn, in pixels
  varying float vSpan; // the sprite's size, in pixels

  void main() {
    vec4 aHole = uHoles[int(aSlot + 0.5)];
    vec3 rel = position - aHole.xyz;
    float r = length(rel.xz);

    // Matter heats up as it spirals in: its own color, then orange, white, and blue-white at the shadow's edge.
    float heat = 1.0 - smoothstep(aHole.w, aHole.w * 4.0, r);
    vec3 hot = mix(vec3(1.0, 0.42, 0.1), vec3(1.0, 0.82, 0.55), smoothstep(0.2, 0.7, heat));
    hot = mix(hot, vec3(0.7, 0.82, 1.0), smoothstep(0.8, 1.0, heat));

    // Doppler beaming. Matter orbits faster further in, at BEAMING.speed of light at the shadow's edge. Moving
    // toward the camera it's brighter by the Doppler factor cubed, and bluer; moving away, dimmer and redder.
    vec3 orbit = normalize(vec3(rel.z, 0.0, -rel.x) + 1e-6); // the way disk.js turns it
    float beta = ${glsl(BEAMING.speed)} * sqrt(aHole.w / max(r, aHole.w));
    float toward = dot(orbit, normalize(cameraPosition - position));
    float doppler = sqrt(1.0 - beta * beta) / (1.0 - beta * toward);
    float shift = ${glsl(BEAMING.shift)} * clamp(log2(doppler), -1.0, 1.0);
    vec3 beaming = vec3(1.0 - shift, 1.0, 1.0 + shift) * min(doppler * doppler * doppler, ${glsl(BEAMING.most)});

    vec4 view = viewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * view;

    float size = uSize * aScale / -view.z;
    float blob = max(size, 1.0); // a whole star's sprite
    vec3 color = mix(aColor, hot, heat) * (0.8 + 1.4 * heat) * beaming;

    // Torn apart by the tide, a star flares, hot and blue, then fades back to disk matter while it's drawn out into a
    // stream along the way it's moving, ${glsl(TIDE.arc)} radians of an orbit long at most. Only within reach: further
    // out (falling back from the wind, say) it isn't orbiting yet, and it's drawn as a dot. The stream is a line across
    // a bigger sprite (see diskFragmentShader), dimmer the longer it gets, so a star's light is spread along it rather
    // than added to.
    vec2 axis = vec2(0.0);
    float torn = aTorn < 0.0 ? -1.0 : max(uTime - aTorn, 0.0);
    if (torn >= 0.0) {
      float flash = ${glsl(TIDE.flare)} * exp(-torn / ${glsl(TIDE.fade)});
      float peak = max(max(color.r, color.g), color.b);
      color = mix(color, vec3(0.7, 0.82, 1.0) * peak, flash / (1.0 + flash)) * (1.0 + flash);

      // In the wind it's a gust, not a stream; settling back, the stream grows back with it.
      float calm = aWind > 0.0 ? 0.0 : 1.0 - sqrt(clamp(-aWind / ${glsl(EDDINGTON.settle)}, 0.0, 1.0));
      float reach = ${glsl(REACH)} * aHole.w;
      float inside = 1.0 - smoothstep(reach, ${glsl(TIDE.fadeOut)} * reach, r);
      float arc = ${glsl(TIDE.arc)} * (1.0 - exp(-torn / ${glsl(TIDE.grow)})) * calm * inside;
      float speed = length(aMotion);
      vec3 way = speed > 1e-6 * aHole.w ? vec3(aMotion.x, 0.0, aMotion.y) / speed : orbit;
      vec3 along = way * (0.5 * arc * min(r, reach));
      vec4 ahead = projectionMatrix * viewMatrix * vec4(position + along, 1.0);
      vec4 behind = projectionMatrix * viewMatrix * vec4(position - along, 1.0);
      if (ahead.w > 0.0 && behind.w > 0.0) {
        axis = 0.25 * (ahead.xy / ahead.w - behind.xy / behind.w) * uScreen * vec2(1.0, -1.0);
        float stretch = length(axis);
        if (stretch > 0.5 * uMost) axis *= 0.5 * uMost / stretch;
        color *= blob / (blob + length(axis));
      }
    }
    vAxis = axis;
    vRadius = 0.5 * blob;
    vSpan = blob + 2.0 * length(axis);
    gl_PointSize = vSpan;

    // Blown out past the Eddington limit, it's a pale gust instead, fading as it slows and spreads. Settling back
    // into the disk, it turns back from that faded gust into disk matter.
    vec3 pale = mix(aColor, vec3(0.72, 0.84, 1.0), 0.65);
    if (aWind > 0.0) color = pale * (0.35 + 0.75 * clamp(aWind / ${glsl(EDDINGTON.life)}, 0.0, 1.0));
    else if (aWind < 0.0) color = mix(color, pale * 0.35, sqrt(clamp(-aWind / ${glsl(EDDINGTON.settle)}, 0.0, 1.0)));
    vColor = color * min(size, 1.0);
  }
`;

export const jetVertexShader = /* glsl */ `
  uniform float uSize;

  attribute float aScale;
  attribute float aLife;

  varying vec3 vColor;

  void main() {
    vec4 view = viewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * view;

    float size = uSize * aScale / -view.z;
    gl_PointSize = max(size, 1.0);
    vColor = vec3(0.5, 0.68, 1.0) * aLife * aLife * 1.6 * min(size, 1.0);
  }
`;

// Screen-space gravitational lensing for every black hole on screen: bends the rendered image
// around each one, blacks out its shadow and adds a photon ring. Mergers' ripples bend it too.
export const lensFragmentShader = /* glsl */ `
  #define MAX_LENSES ${MAX_LENSES}

  uniform sampler2D tDiffuse;
  uniform vec4 uLenses[MAX_LENSES]; // xy: center (uv) · z: shadow radius (fraction of screen height) · w: ring brightness
  uniform vec3 uTints[MAX_LENSES]; // photon ring color: whether it outweighs you
  uniform vec3 uSpins[MAX_LENSES]; // xy: the way to the side turning toward the camera (unit, screen-height units) · z: spin as seen
  uniform int uLensCount;
  uniform float uAspect;
  uniform float uPixel; // one pixel, as a fraction of screen height
  uniform vec4 uRipples[${MAX_RIPPLES}]; // a merger's ripple · xy: center (uv) · z: its front's radius · w: its width (both fractions of screen height)
  uniform float uBends[${MAX_RIPPLES}]; // how far each ripple bends the image at most (fraction of screen height)
  uniform int uRippleCount;

  varying vec2 vUv;

  void main() {
    vec2 toScreen = vec2(uAspect, 1.0); // uv → units of screen height, so circles stay round
    vec2 deflection = vec2(0.0);
    float shadow = 1.0;
    vec3 glow = vec3(0.0);

    for (int i = 0; i < MAX_LENSES; i++) {
      if (i >= uLensCount) break;
      vec4 lens = uLenses[i];
      vec2 delta = (vUv - lens.xy) * toScreen;
      float d = length(delta);
      float radius = lens.z;
      float einstein = radius * ${glsl(EINSTEIN)};

      // Point-lens equation: light seen at distance d from the lens comes from d - E²/d, so whatever is
      // right behind the hole wraps around it as an Einstein ring. Faded out with distance, so a few
      // lenses don't warp the whole screen.
      float falloff = 1.0 - smoothstep(einstein * 6.0, einstein * 14.0, d);
      deflection -= delta / max(d, 1e-6) * (einstein * einstein / max(d, radius)) * falloff;

      // Spin: the shadow is cut flat on the side turning toward the camera and shifted away from it, and the photon
      // ring is brighter on that side. "shaped" is how far out of that shape this pixel is, as if from the middle of a
      // round shadow, so a hole that doesn't spin is drawn as it always was. The deflection above stays round.
      vec3 spin = uSpins[i];
      vec2 p = delta / radius;
      float cut = dot(p, spin.xy) - (1.0 - ${glsl(SPIN.flatten)} * spin.z);
      float shaped = radius * (1.0 + max(length(p + spin.xy * ${glsl(SPIN.shift)} * spin.z) - 1.0, cut));
      float beam = 1.0 + ${glsl(SPIN.beam)} * spin.z * dot(delta / max(d, 1e-6), spin.xy);

      float edge = max(radius * 0.03, uPixel);
      float outside = smoothstep(radius - edge, radius + edge, shaped);
      shadow *= outside;

      float ring = (shaped - radius * 1.04) / (radius * 0.05 + uPixel);
      glow += uTints[i] * lens.w * beam * outside * (exp(-ring * ring) + 0.25 * exp(-(shaped - radius) / (radius * 0.6)));
    }

    // Mergers' gravitational waves: a ring running outward from each, pushing the image out and pulling it in,
    // with a faint sheen on its crests so it reads against empty space too.
    float sheen = 0.0;
    for (int i = 0; i < ${MAX_RIPPLES}; i++) {
      if (i >= uRippleCount) break;
      vec4 ripple = uRipples[i];
      vec2 delta = (vUv - ripple.xy) * toScreen;
      float d = length(delta);
      float x = (d - ripple.z) / ripple.w;
      float wave = sin(x * 4.0) * exp(-x * x);
      deflection += delta / max(d, 1e-6) * uBends[i] * wave;
      sheen += max(wave, 0.0) * uBends[i] / ripple.w;
    }

    vec2 uv = vUv + deflection / toScreen;
    uv = 1.0 - abs(1.0 - abs(uv)); // mirror at the screen edges instead of smearing

    vec3 color = texture2D(tDiffuse, uv).rgb * shadow + glow + vec3(0.35, 0.45, 0.7) * ${glsl(MERGER.sheen)} * sheen;
    gl_FragColor = vec4(color, 1.0);
  }
`;

// Rings lying flat on the galactic plane, around a black hole or at your reach. The quad spans ±1.3 and the
// ring sits at radius 1, at least uWidth pixels thick however far away it is, and dashed if uDashes > 0.
export const ringVertexShader = /* glsl */ `
  varying vec2 vLocal;

  void main() {
    vLocal = position.xz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const ringFragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uWidth; // the thinnest it's drawn, in pixels
  uniform float uDashes; // how many dashes around it, or 0 for a solid ring

  varying vec2 vLocal;

  void main() {
    float d = length(vLocal);
    float pixel = fwidth(d); // one pixel, in units of the ring's radius
    float halfWidth = max(0.5 * uWidth * pixel, 0.015);
    float alpha = 1.0 - smoothstep(halfWidth - 0.5 * pixel, halfWidth + 0.5 * pixel, abs(d - 1.0));

    if (uDashes > 0.0) {
      float around = atan(vLocal.y, vLocal.x) / 6.2831853 * uDashes;
      float soft = min(fwidth(around), 0.1); // fwidth jumps where atan wraps around
      alpha *= smoothstep(0.2 - soft, 0.2 + soft, abs(fract(around) - 0.5));
    }

    gl_FragColor = vec4(uColor, alpha * uOpacity);
    #include <colorspace_fragment>
  }
`;

export const passVertexShader = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
