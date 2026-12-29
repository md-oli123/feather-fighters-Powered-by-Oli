// Draws the shuttlecock icons as PNG files (no dependencies).
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const GREEN = [11, 93, 59], WHITE = [255, 255, 255], YELLOW = [255, 211, 77];

// Colour at a point in a 100x100 design space.
function pixel(x, y) {
  if ((x - 50) ** 2 + (y - 71) ** 2 <= 12 ** 2 && y >= 65) return YELLOW; // cork
  if (y >= 22 && y <= 65) {
    const t = (65 - y) / 43;               // 0 at cork, 1 at feather tips
    const half = 11 + 17 * t;
    const u = (x - 50) / half;             // -1..1 across the skirt
    if (Math.abs(u) <= 1) {
      const gap = Math.abs(((u + 1) * 2.5) % 1 - 0.5) > 0.44 && y < 57; // feather splits
      const band = y > 48 && y < 52;
      if (!gap && !band) return WHITE;
    }
  }
  return GREEN;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

// scale < 1 shrinks the artwork into the safe zone of a maskable icon.
function png(size, scale) {
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0];
      for (let s = 0; s < 9; s++) {
        const x = (((px + (s % 3 + 0.5) / 3) / size) * 100 - 50) / scale + 50;
        const y = (((py + (Math.floor(s / 3) + 0.5) / 3) / size) * 100 - 50) / scale + 50;
        pixel(x, y).forEach((c, i) => { sum[i] += c; });
      }
      sum.forEach((c, i) => { raw[py * (size * 3 + 1) + 1 + px * 3 + i] = Math.round(c / 9); });
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const dir = new URL('../icons/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('icon-192.png', dir), png(192, 1.15));
writeFileSync(new URL('icon-512.png', dir), png(512, 1.15));
writeFileSync(new URL('icon-maskable-512.png', dir), png(512, 0.95));
console.log('Icons written to icons/');
