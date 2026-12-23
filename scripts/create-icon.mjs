import { mkdir, writeFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';

const out = new URL('../assets/', import.meta.url);
await mkdir(out, { recursive: true });

function distToSegment(x, y, a, b) {
  const vx = b[0] - a[0], vy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(x - (a[0] + t * vx), y - (a[1] + t * vy));
}

const wave = [[43, 133], [83, 133], [103, 99], [124, 160], [146, 112], [161, 134], [178, 121], [213, 121]];
function pixel(x, y) {
  const cx = Math.max(20 - x, 0, x - 236), cy = Math.max(20 - y, 0, y - 236);
  const outside = Math.hypot(cx, cy) > 37 || (x < 20 && y < 20) || (x > 236 && y < 20) || (x < 20 && y > 236) || (x > 236 && y > 236);
  // Rounded-square signed distance, centered at 128 with a 108 px corner radius.
  const qx = Math.abs(x - 128) - 78, qy = Math.abs(y - 128) - 78;
  const roundedDistance = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 30;
  if (outside || roundedDistance > 0) return [0, 0, 0, 0];

  const blend = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  let color = blend([31, 43, 56], [15, 20, 28], y / 256);
  const ring = Math.hypot(x - 185, y - 74);
  if (ring < 36) color = blend(color, [103, 70, 179], Math.max(0, 1 - ring / 36) * 0.14);
  const d = Math.min(...wave.slice(0, -1).map((point, i) => distToSegment(x, y, point, wave[i + 1])));
  if (d < 19) color = blend(color, [154, 105, 255], Math.max(0, 1 - d / 19) * 0.2);
  if (d < 7.3) color = blend([181, 248, 83], [215, 255, 161], Math.max(0, 1 - d / 7.3) * 0.35);
  return [...color, 255];
}

function raster(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = 4;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sum = [0, 0, 0, 0];
    for (let sy = 0; sy < samples; sy++) for (let sx = 0; sx < samples; sx++) {
      const p = pixel((x + (sx + .5) / samples) * 256 / size, (y + (sy + .5) / samples) * 256 / size);
      for (let c = 0; c < 4; c++) sum[c] += p[c];
    }
    const i = (y * size + x) * 4;
    for (let c = 0; c < 4; c++) rgba[i + c] = Math.round(sum[c] / (samples * samples));
  }
  return rgba;
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  return c >>> 0;
});
function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const name = Buffer.from(type), size = Buffer.alloc(4), checksum = Buffer.alloc(4);
  size.writeUInt32BE(data.length); checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([size, name, data, checksum]);
}
function png(size, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4); header[8] = 8; header[9] = 6;
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) rgba.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), pngChunk('IHDR', header), pngChunk('IDAT', deflateSync(rows, { level: 9 })), pngChunk('IEND', Buffer.alloc(0))]);
}
function dib(size, rgba) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); header.writeInt32LE(size, 4); header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12); header.writeUInt16LE(32, 14);
  const xor = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const from = (y * size + x) * 4, to = ((size - 1 - y) * size + x) * 4;
    xor[to] = rgba[from + 2]; xor[to + 1] = rgba[from + 1]; xor[to + 2] = rgba[from]; xor[to + 3] = rgba[from + 3];
  }
  const stride = Math.ceil(size / 32) * 4, mask = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (rgba[(y * size + x) * 4 + 3] < 128) mask[(size - 1 - y) * stride + (x >>> 3)] |= 0x80 >>> (x & 7);
  return Buffer.concat([header, xor, mask]);
}

const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = sizes.map(size => ({ size, rgba: raster(size) }));
await writeFile(new URL('studyflow.png', out), png(256, images.at(-1).rgba));
const icoHeader = Buffer.alloc(6 + images.length * 16);
icoHeader.writeUInt16LE(0, 0); icoHeader.writeUInt16LE(1, 2); icoHeader.writeUInt16LE(images.length, 4);
let offset = icoHeader.length;
const payloads = images.map(({ size, rgba }, index) => {
  const data = dib(size, rgba), entry = 6 + index * 16;
  icoHeader[entry] = size === 256 ? 0 : size; icoHeader[entry + 1] = size === 256 ? 0 : size;
  icoHeader.writeUInt16LE(1, entry + 4); icoHeader.writeUInt16LE(32, entry + 6);
  icoHeader.writeUInt32LE(data.length, entry + 8); icoHeader.writeUInt32LE(offset, entry + 12);
  offset += data.length;
  return data;
});
await writeFile(new URL('studyflow.ico', out), Buffer.concat([icoHeader, ...payloads]));
