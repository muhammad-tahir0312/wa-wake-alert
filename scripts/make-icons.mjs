// Generates the extension icons (an alarm clock on a red rounded square)
// as PNG files using only Node's built-in zlib. Run: npm run icons
import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'extension', 'icons');
mkdirSync(outDir, { recursive: true });

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td) >>> 0);
  return Buffer.concat([len, td, crc]);
}

function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
      raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Shape in unit coordinates: returns 'bg' | 'fg' | null.
function shape(u, v) {
  const r = 0.2;
  const cx = Math.min(Math.max(u, r), 1 - r);
  const cy = Math.min(Math.max(v, r), 1 - r);
  if (Math.hypot(u - cx, v - cy) > r) return null;
  const d = Math.hypot(u - 0.5, v - 0.56);
  if (d > 0.25 && d < 0.33) return 'fg'; // clock ring
  if (Math.hypot(u - 0.26, v - 0.24) < 0.1 || Math.hypot(u - 0.74, v - 0.24) < 0.1) return 'fg'; // bells
  if (Math.abs(u - 0.5) < 0.035 && v > 0.38 && v < 0.58) return 'fg'; // minute hand
  if (Math.abs(v - 0.56) < 0.035 && u > 0.47 && u < 0.64) return 'fg'; // hour hand
  return 'bg';
}

const BG = [207, 34, 46];
const FG = [255, 255, 255];
for (const size of [16, 32, 48, 128]) {
  const ss = 4;
  const data = png(size, (x, y) => {
    let r = 0, g = 0, b = 0, a = 0;
    for (let i = 0; i < ss; i++) {
      for (let j = 0; j < ss; j++) {
        const s = shape((x + (i + 0.5) / ss) / size, (y + (j + 0.5) / ss) / size);
        if (!s) continue;
        const c = s === 'fg' ? FG : BG;
        r += c[0];
        g += c[1];
        b += c[2];
        a += 1;
      }
    }
    if (!a) return [0, 0, 0, 0];
    return [Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round((255 * a) / (ss * ss))];
  });
  writeFileSync(join(outDir, `icon-${size}.png`), data);
}
console.log('Icons written to', outDir);
