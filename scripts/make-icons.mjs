// Generates public/icon-192.png and public/icon-512.png (purple rounded square + white progress ring).
// Pure Node (zlib), no dependencies. Run once: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

function icon(size) {
  const px = Buffer.alloc(size * size * 4);
  const bg = [0x5b, 0x3f, 0xd6];
  const r = size * 0.22; // corner radius
  const cx = size / 2;
  const cy = size / 2;
  const ringR = size * 0.3;
  const ringW = size * 0.06;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      // rounded-rect mask
      const dx = Math.max(r - x, 0, x - (size - 1 - r));
      const dy = Math.max(r - y, 0, y - (size - 1 - r));
      const inside = dx * dx + dy * dy <= r * r;
      if (!inside) continue;
      let [R, G, B] = bg;
      const d = Math.hypot(x - cx, y - cy);
      const ang = (Math.atan2(y - cy, x - cx) + Math.PI * 2.5) % (Math.PI * 2); // 0 at top, clockwise
      if (Math.abs(d - ringR) <= ringW / 2) {
        const full = ang <= Math.PI * 2 * 0.9; // 90% arc = 650/720
        const a = full ? 1 : 0.35;
        R = Math.round(R + (255 - R) * a);
        G = Math.round(G + (255 - G) * a);
        B = Math.round(B + (255 - B) * a);
      }
      if (d <= size * 0.09) [R, G, B] = [255, 255, 255];
      px[i] = R;
      px[i + 1] = G;
      px[i + 2] = B;
      px[i + 3] = 255;
    }
  }
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const s of [192, 512]) {
  writeFileSync(fileURLToPath(new URL(`../public/icon-${s}.png`, import.meta.url)), icon(s));
  console.log(`wrote public/icon-${s}.png`);
}
