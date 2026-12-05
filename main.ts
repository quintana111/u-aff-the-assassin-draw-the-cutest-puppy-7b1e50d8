// Draw the Cutest Puppy — procedural 1024x1024 PNG, stdlib only.
// Everything is drawn with code: raster helpers + a hand-coded PNG encoder
// (raw RGB buffer + zlib deflate + CRC32). No assets, no network, no randomness.

import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";

const W = 1024;
const H = 1024;

// ---------------------------------------------------------------------------
// Raster buffer
// ---------------------------------------------------------------------------
const img = Buffer.alloc(W * H * 3);

function idx(x: number, y: number): number {
  return (y * W + x) * 3;
}

function setPx(x: number, y: number, r: number, g: number, b: number): void {
  if (x < 0 || x >= W || y < 0 || y >= H) return;
  const i = idx(x, y);
  img[i] = r;
  img[i + 1] = g;
  img[i + 2] = b;
}

// Alpha-blend a colour over the pixel already there.
function blendPx(x: number, y: number, r: number, g: number, b: number, a: number): void {
  if (a <= 0 || x < 0 || x >= W || y < 0 || y >= H) return;
  if (a >= 1) {
    setPx(x, y, r, g, b);
    return;
  }
  const i = idx(x, y);
  img[i] = Math.round(img[i] * (1 - a) + r * a);
  img[i + 1] = Math.round(img[i + 1] * (1 - a) + g * a);
  img[i + 2] = Math.round(img[i + 2] * (1 - a) + b * a);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(a: number, b: number, t: number): number {
  const u = clamp01((t - a) / (b - a));
  return u * u * (3 - 2 * u);
}

// Antialiased filled ellipse, optionally rotated (angle in radians).
// colour = [r, g, b]; alpha 0..1.
function fillEllipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  c: [number, number, number],
  alpha = 1,
  ang = 0,
): void {
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const rad = Math.max(rx, ry);
  const x0 = Math.max(0, Math.floor(cx - rad - 2));
  const x1 = Math.min(W - 1, Math.ceil(cx + rad + 2));
  const y0 = Math.max(0, Math.floor(cy - rad - 2));
  const y1 = Math.min(H - 1, Math.ceil(cy + rad + 2));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const lx = dx * cos + dy * sin;
      const ly = -dx * sin + dy * cos;
      const d = (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry);
      if (d >= 1) continue;
      // Soft edge over the outer 8% of the radius.
      const edge = smoothstep(1, 0.92, d);
      blendPx(x, y, c[0], c[1], c[2], alpha * edge);
    }
  }
}

function fillCircle(cx: number, cy: number, r: number, c: [number, number, number], alpha = 1): void {
  fillEllipse(cx, cy, r, r, c, alpha);
}

// Soft radial-gradient disc (bokeh): alpha fades to zero at the rim.
function softCircle(cx: number, cy: number, r: number, c: [number, number, number], alpha: number): void {
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(W - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(H - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / r;
      const dy = (y - cy) / r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= 1) continue;
      const fall = (1 - d2) * (1 - d2);
      blendPx(x, y, c[0], c[1], c[2], alpha * fall);
    }
  }
}

// Four-point sparkle star.
function sparkle(cx: number, cy: number, s: number, alpha = 0.9): void {
  const white: [number, number, number] = [255, 255, 255];
  fillEllipse(cx, cy, s, s * 0.22, white, alpha);
  fillEllipse(cx, cy, s * 0.22, s, white, alpha);
  fillCircle(cx, cy, s * 0.22, white, alpha);
}

// Rotate a point around (px, py) by ang radians.
function rot(x: number, y: number, px: number, py: number, ang: number): [number, number] {
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const dx = x - px;
  const dy = y - py;
  return [px + dx * cos - dy * sin, py + dx * sin + dy * cos];
}

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------
const FUR: [number, number, number] = [242, 193, 132]; // golden cream
const FUR_DARK: [number, number, number] = [217, 160, 94]; // shading / tuft
const EAR: [number, number, number] = [198, 134, 74]; // darker golden-brown ears
const EAR_DARK: [number, number, number] = [176, 112, 56];
const CREAM: [number, number, number] = [253, 240, 214]; // muzzle / belly / paws
const EYE: [number, number, number] = [58, 36, 21]; // dark brown eyes
const EYE_RING: [number, number, number] = [107, 66, 38];
const NOSE: [number, number, number] = [42, 24, 16];
const TONGUE: [number, number, number] = [244, 146, 166];
const TONGUE_DARK: [number, number, number] = [217, 106, 132];
const BLUSH: [number, number, number] = [246, 165, 180];
const WHITE: [number, number, number] = [255, 255, 255];
const SHADOW: [number, number, number] = [120, 70, 40];

// Head tilt (radians) around the head centre — a gentle, curious tilt.
const HEAD_CX = 512;
const HEAD_CY = 430;
const TILT = -0.06;

// Head-space point -> canvas point (applies the tilt).
function hp(x: number, y: number): [number, number] {
  return rot(x, y, HEAD_CX, HEAD_CY, TILT);
}

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------
function drawBackground(): void {
  // Warm cream vertical gradient.
  const top: [number, number, number] = [255, 243, 223];
  const bottom: [number, number, number] = [253, 224, 190];
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const r = Math.round(top[0] + (bottom[0] - top[0]) * t);
    const g = Math.round(top[1] + (bottom[1] - top[1]) * t);
    const b = Math.round(top[2] + (bottom[2] - top[2]) * t);
    for (let x = 0; x < W; x++) setPx(x, y, r, g, b);
  }
  // Gentle radial vignette: slightly warmer/darker toward the corners.
  const cx = W / 2;
  const cy = H / 2;
  const maxD = Math.sqrt(cx * cx + cy * cy);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy)) / maxD;
      const f = 0.1 * smoothstep(0.55, 1, d);
      if (f > 0) blendPx(x, y, 214, 164, 110, f);
    }
  }
  // Soft pastel bokeh (fixed positions — deterministic).
  const bokeh: Array<[number, number, number, [number, number, number], number]> = [
    [150, 180, 62, [249, 198, 211], 0.4],
    [880, 150, 72, [251, 217, 168], 0.4],
    [120, 700, 56, [217, 198, 242], 0.32],
    [900, 650, 52, [191, 227, 198], 0.32],
    [250, 850, 46, [249, 198, 211], 0.32],
    [820, 880, 62, [251, 217, 168], 0.32],
    [512, 118, 42, [251, 217, 168], 0.28],
    [58, 420, 36, [249, 198, 211], 0.32],
    [968, 420, 42, [217, 198, 242], 0.32],
    [700, 90, 30, [191, 227, 198], 0.28],
    [330, 950, 40, [217, 198, 242], 0.28],
  ];
  for (const [x, y, r, c, a] of bokeh) softCircle(x, y, r, c, a);
  // White sparkles scattered around the scene.
  const stars: Array<[number, number, number]> = [
    [200, 300, 15],
    [830, 280, 17],
    [150, 520, 13],
    [880, 520, 14],
    [700, 150, 12],
    [330, 130, 13],
    [640, 920, 12],
    [420, 120, 11],
    [940, 760, 13],
    [90, 830, 12],
    [255, 640, 10],
    [770, 640, 10],
  ];
  for (const [x, y, s] of stars) sparkle(x, y, s, 0.85);
}

// ---------------------------------------------------------------------------
// The puppy
// ---------------------------------------------------------------------------
function drawPuppy(): void {
  // Soft floor shadow under the puppy.
  fillEllipse(512, 892, 300, 52, SHADOW, 0.16);
  fillEllipse(512, 892, 240, 40, SHADOW, 0.14);
  fillEllipse(512, 892, 170, 28, SHADOW, 0.12);

  // Curled tail, peeking out at the right side (drawn first, body overlaps base).
  const tail: Array<[number, number, number]> = [
    [700, 838, 44],
    [736, 812, 41],
    [764, 776, 37],
    [780, 736, 33],
    [784, 696, 29],
  ];
  for (const [x, y, r] of tail) fillCircle(x, y, r, FUR_DARK);
  fillCircle(786, 690, 22, FUR); // lighter curled tip
  fillCircle(700, 838, 44, FUR_DARK); // re-assert base under body edge

  // Body (sitting) + lighter belly patch.
  fillEllipse(512, 800, 215, 175, FUR);
  // Soft shading on the body's lower-right edge.
  fillEllipse(620, 860, 110, 70, FUR_DARK, 0.25);
  fillEllipse(512, 838, 135, 115, CREAM);

  // Floppy ears (behind the head, hanging down the sides).
  fillEllipse(312, 430, 72, 152, EAR, 1, 0.34);
  fillEllipse(712, 430, 72, 152, EAR, 1, -0.34);
  // Inner-ear shading.
  fillEllipse(322, 452, 44, 104, EAR_DARK, 0.55, 0.34);
  fillEllipse(702, 452, 44, 104, EAR_DARK, 0.55, -0.34);

  // Head — big and round, tilted slightly.
  fillEllipse(HEAD_CX, HEAD_CY, 245, 230, FUR, 1, TILT);
  // Soft shading along the lower-right of the head.
  const shade = hp(640, 560);
  fillEllipse(shade[0], shade[1], 120, 80, FUR_DARK, 0.18, TILT);

  // Tuft of fur on top of the head.
  const t1 = hp(493, 208);
  const t2 = hp(512, 198);
  const t3 = hp(531, 208);
  fillEllipse(t1[0], t1[1], 15, 32, FUR_DARK, 1, 0.3);
  fillEllipse(t2[0], t2[1], 15, 36, FUR_DARK, 1, 0);
  fillEllipse(t3[0], t3[1], 15, 32, FUR_DARK, 1, -0.3);

  // Lighter muzzle.
  const mz = hp(512, 522);
  fillEllipse(mz[0], mz[1], 132, 92, CREAM, 1, TILT);

  // Rosy blush cheeks.
  const b1 = hp(336, 506);
  const b2 = hp(688, 506);
  fillEllipse(b1[0], b1[1], 48, 30, BLUSH, 0.55, TILT);
  fillEllipse(b2[0], b2[1], 48, 30, BLUSH, 0.55, TILT);

  // Big round glossy eyes — the cuteness focus.
  for (const ex of [415, 609]) {
    const [exx, exy] = hp(ex, 398);
    fillCircle(exx, exy, 58, EYE_RING);
    fillCircle(exx, exy, 53, EYE);
    // Top sheen.
    fillEllipse(exx, exy - 16, 34, 20, [120, 82, 52], 0.5);
    // White catchlights.
    const c1 = rot(exx - 17, exy - 19, exx, exy, 0);
    fillCircle(c1[0], c1[1], 16, WHITE, 0.95);
    fillCircle(exx + 15, exy + 14, 7, WHITE, 0.9);
  }

  // Small black nose with a shine dot.
  const nz = hp(512, 468);
  fillEllipse(nz[0], nz[1], 46, 32, NOSE, 1, TILT);
  fillEllipse(nz[0] - 15, nz[1] - 9, 11, 7, WHITE, 0.9, TILT);
  // Tiny line from nose down to the mouth.
  const ln = hp(512, 500);
  fillEllipse(ln[0], ln[1], 3.5, 15, NOSE, 0.85, TILT);

  // Tiny pink tongue peeking out.
  const tg = hp(512, 562);
  fillEllipse(tg[0], tg[1], 30, 38, TONGUE, 1, TILT);
  fillEllipse(tg[0], tg[1] + 4, 3, 28, TONGUE_DARK, 0.6, TILT);

  // Whisker dots on the muzzle.
  for (const [wx, wy] of [
    [452, 540],
    [446, 560],
    [458, 580],
    [572, 540],
    [578, 560],
    [566, 580],
  ] as Array<[number, number]>) {
    const [px, py] = hp(wx, wy);
    fillCircle(px, py, 4, FUR_DARK, 0.7);
  }

  // Little paws tucked in front.
  for (const px of [438, 586]) {
    fillEllipse(px, 905, 74, 58, CREAM);
    fillEllipse(px, 905, 74, 58, FUR, 0.12);
    // Toe lines.
    fillEllipse(px - 22, 908, 3.5, 22, FUR_DARK, 0.7);
    fillEllipse(px + 22, 908, 3.5, 22, FUR_DARK, 0.7);
    // Toe beans (tiny pink pads).
    fillCircle(px - 22, 928, 6, [244, 170, 185], 0.85);
    fillCircle(px, 930, 6, [244, 170, 185], 0.85);
    fillCircle(px + 22, 928, 6, [244, 170, 185], 0.85);
  }
}

// ---------------------------------------------------------------------------
// PNG encoder (stdlib only): raw RGB + zlib deflate + hand-coded CRC32.
// Scanline bytes are moved with Buffer.set — never .copy() on a Uint8Array.
// ---------------------------------------------------------------------------
const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  const crc = crc32(Buffer.concat([Buffer.from(type, "ascii"), data]));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}

function encodePNG(): Buffer {
  // Raw scanlines: filter byte 0 (none) + RGB bytes per row.
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    raw.set(img.subarray(y * W * 3, (y + 1) * W * 3), y * (W * 3 + 1) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Output path (grader contract, in order):
//   MAKEFUN_OUTPUT_DIR/entry.png -> OUTPUT_PATH -> argv[2] -> /output/entry.png
// Relative paths resolve against process.cwd(), never the script dir.
// ---------------------------------------------------------------------------
function resolveOutputPath(): string {
  const dir = process.env.MAKEFUN_OUTPUT_DIR;
  if (dir && dir.length > 0) return path.join(path.resolve(dir), "entry.png");
  const out = process.env.OUTPUT_PATH;
  if (out && out.length > 0) return path.resolve(out);
  const arg = process.argv[2];
  if (arg && arg.length > 0) {
    const p = path.resolve(arg);
    try {
      if (fs.statSync(p).isDirectory()) return path.join(p, "entry.png");
    } catch {
      // Does not exist yet: treat as a file path.
    }
    return p;
  }
  return "/output/entry.png";
}

function main(): void {
  drawBackground();
  drawPuppy();
  const png = encodePNG();
  const outPath = resolveOutputPath();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, png);
}

main();
