// Draws the web manifest's icons (public/icons/) as PNGs, with no dependencies: a black hole's shadow, its photon
// ring brighter on the side turning toward you, a glow, and the near side of its disk across the front. Run it
// again only to change them; the PNGs are checked in.
//
//   node scripts/icons.js
//
// `any` icons are a dark disc on transparent; `maskable` ones fill the square and keep the hole inside the
// central 80% circle a launcher may crop them to; `apple` fills the square too (iOS rounds the corners itself).
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const OUT = new URL('../public/icons/', import.meta.url);
const ICONS = [
  { file: 'icon-192.png', size: 192, kind: 'any' },
  { file: 'icon-512.png', size: 512, kind: 'any' },
  { file: 'maskable-512.png', size: 512, kind: 'maskable' },
  { file: 'apple-touch-icon.png', size: 180, kind: 'apple' },
];
const BACKGROUND = [5, 6, 10]; // #05060a, the loading screen's
const SHADOW = [2, 2, 7]; // #020207
const WARM = [1, 0.55, 0.3]; // how fast each channel saturates: orange, going white where it's brightest
const SAMPLES = 4; // per side, per pixel

mkdirSync(OUT, { recursive: true });
for (const icon of ICONS) writeFileSync(new URL(icon.file, OUT), png(icon.size, draw(icon)));
console.log(`Wrote ${ICONS.map((icon) => icon.file).join(', ')} to public/icons/`);

// RGBA bytes for one icon.
function draw({ size, kind }) {
  const radius = kind === 'any' ? 0.5 : 0.4; // the photon ring's, in units of the half-width
  const pixels = new Uint8Array(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0, 0];
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const x = ((px + (sx + 0.5) / SAMPLES) / size) * 2 - 1;
          const y = ((py + (sy + 0.5) / SAMPLES) / size) * 2 - 1;
          const [r, g, b, a] = sample(x, y, radius, kind);
          sum[0] += r * a;
          sum[1] += g * a;
          sum[2] += b * a;
          sum[3] += a;
        }
      }
      const i = (py * size + px) * 4;
      const n = SAMPLES * SAMPLES;
      const alpha = sum[3] / n;
      for (let c = 0; c < 3; c++) pixels[i + c] = alpha > 0 ? Math.round((sum[c] / sum[3]) * 255) : 0;
      pixels[i + 3] = Math.round(alpha * 255);
    }
  }
  return pixels;
}

// One point of the icon, x right and y down from -1 to 1: [r, g, b] from 0 to 1, and its coverage.
function sample(x, y, R, kind) {
  const r = Math.hypot(x, y);
  if (kind === 'any' && r > 1) return [0, 0, 0, 0];

  // The photon ring and its glow, brighter on the left (the side of the disk coming toward you).
  const beaming = 1 + 0.6 * (r > 0 ? -x / r : 0);
  let light = 1.6 * Math.exp(-(((r - R) / (0.06 * R)) ** 2)) * beaming;
  if (r > R) light += 0.5 * Math.exp(-(r - R) / (0.3 * R)) * beaming;

  // The near side of the disk, a thin band across the front, over the shadow too, fading at its ends.
  const along = Math.abs(x) / (1.8 * R);
  if (along < 1) {
    const tilt = y - 0.08 * x; // a slight tilt
    light += 1.1 * Math.exp(-((tilt / (0.045 * R)) ** 2)) * (1 - along ** 2) * (1 - 0.4 * Math.tanh(x / (0.4 * R)));
  }

  const shadow = r < 0.86 * R;
  const base = shadow ? SHADOW : BACKGROUND;
  const rgb = base.map((value, c) => {
    const lit = 1 - Math.exp(-1.8 * light * WARM[c]); // soft clip: the brightest goes toward white
    return Math.min(1, value / 255 + lit);
  });
  return [...rgb, 1];
}

// A minimal PNG: one IDAT, 8-bit RGBA, no filtering.
function png(size, pixels) {
  const rows = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    rows[y * (size * 4 + 1)] = 0;
    Buffer.from(pixels.buffer, y * size * 4, size * 4).copy(rows, y * (size * 4 + 1) + 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8 bits, RGBA, deflate, no filter method, no interlace
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function crc32(bytes) {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}
