// Draws the bachata couple used behind the app: node tools/draw-couple.mjs img/couple.png
// Icons: node tools/draw-couple.mjs img/icon-512.png icon 512
// Every body part is a curve with a changing thickness; parts melt together and get lit from behind.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const W = 1000, H = 1250;
const out = process.argv[2] || 'img/couple.png';
const icon = process.argv[3] === 'icon' ? Number(process.argv[4]) : 0;
const preview = icon || process.argv[3] === 'preview';

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Catmull-Rom through points of any dimension
function spline(p, closed, n = 10) {
  const r = [], L = p.length, at = i => closed ? p[(i + L) % L] : p[clamp(i, 0, L - 1)];
  for (let i = 0; i < (closed ? L : L - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let s = 0; s < n; s++) {
      const t = s / n;
      r.push(b.map((_, k) => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)));
    }
  }
  if (!closed) r.push(p[L - 1]);
  return r;
}
const limb = (...p) => ({ kind: 'limb', pts: spline(p, false, 8) });
const blob = (...p) => ({ kind: 'blob', pts: spline(p, true, 8) });

function field(part) {
  const f = new Float32Array(W * H).fill(1e3), p = part.pts;
  const pad = 70, xs = p.map(q => q[0]), ys = p.map(q => q[1]), rm = part.kind === 'limb' ? Math.max(...p.map(q => q[2])) : 0;
  const x0 = Math.max(0, Math.floor(Math.min(...xs) - rm - pad)), x1 = Math.min(W, Math.ceil(Math.max(...xs) + rm + pad));
  const y0 = Math.max(0, Math.floor(Math.min(...ys) - rm - pad)), y1 = Math.min(H, Math.ceil(Math.max(...ys) + rm + pad));
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    let best = 1e9, inside = false;
    const n = p.length;
    for (let i = 0; i < (part.kind === 'limb' ? n - 1 : n); i++) {
      const a = p[i], b = p[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1];
      const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      const d = Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t) - (part.kind === 'limb' ? a[2] + (b[2] - a[2]) * t : 0);
      if (d < best) best = d;
      if (part.kind === 'blob' && (a[1] > y) !== (b[1] > y) && x < dx * (y - a[1]) / dy + a[0]) inside = !inside;
    }
    f[y * W + x] = inside ? -best : best;
  }
  return f;
}
function melt(parts, k) {
  const f = field(parts[0]);
  for (const q of parts.slice(1)) {
    const g = field(q);
    for (let i = 0; i < f.length; i++) {
      const h = Math.max(k - Math.abs(f[i] - g[i]), 0) / k;
      f[i] = Math.min(f[i], g[i]) - h * h * k * .25;
    }
  }
  return f;
}

const HEAD = [[0,-.5],[.2,-.46],[.33,-.31],[.365,-.15],[.35,-.07],[.455,.075],[.38,.12],[.405,.18],[.37,.215],[.39,.265],[.345,.32],[.355,.41],[.25,.475],[.06,.4],[-.06,.3],[-.22,.32],[-.4,.12],[-.43,-.15],[-.28,-.41]];
const head = (cx, cy, size, deg, flip) => {
  const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
  return blob(...HEAD.map(([x, y]) => { x *= flip ? -size : size; y *= size; return [cx + x * c - y * s, cy + x * s + y * c]; }));
};

const SUIT = '#17050b', SKIN_M = '#43101c', SKIN_F = '#5a1424', DRESS = '#a01b36', HAIR = '#17050b', RIM = '#ff9d8c';
const layers = await import('./pose.mjs?' + Date.now()).then(m => m.default({ limb, blob, head, SUIT, SKIN_M, SKIN_F, DRESS, HAIR }));

const px = new Float32Array(W * H * 4), rim = hex(RIM), SUN = [560, 420];
for (const L of layers) {
  const f = melt(L.parts, L.k ?? 24), col = hex(L.color), glow = L.rim ?? .5;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, a = clamp(.5 - f[i], 0, 1);
    if (!a) continue;
    let nx = f[i + 1] - f[i - 1], ny = f[i + W] - f[i - W]; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
    const up = clamp(.55 - ny * .6 + nx * .15, 0, 1);
    const near = 1 - smooth(260, 720, Math.hypot(x - SUN[0], y - SUN[1]));
    const m = clamp(Math.exp(Math.min(f[i] + 1.5, 0) / 2.6) * up * glow * (.35 + .65 * near), 0, 1), o = i * 4, ia = 1 - a, pa = px[o + 3];
    const na = a + pa * ia;
    for (let c = 0; c < 3; c++) px[o + c] = ((col[c] + (rim[c] - col[c]) * m) * a + px[o + c] * pa * ia) / na;
    px[o + 3] = na;
  }
}

function png(w, h, rgba) {
  const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = b => { let c = ~0 >>> 0; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), r = Buffer.alloc(b.length + 8); r.writeUInt32BE(d.length); b.copy(r, 4); r.writeUInt32BE(crc(b), b.length + 4); return r; };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w); ih.writeUInt32BE(h, 4); ih.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 1; for (let x = 0; x < w * 4; x++) { const v = rgba[y * w * 4 + x]; raw[y * (w * 4 + 1) + 1 + x] = v - (x >= 4 ? rgba[y * w * 4 + x - 4] : 0); } }
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const img = new Uint8Array(W * H * 4), ground = hex('#2b0a13'), sun = hex('#e03a52');
for (let i = 0; i < W * H; i++) {
  const a = px[i * 4 + 3], x = i % W, y = (i / W) | 0;
  if (preview) {
    const s = clamp(400.5 - Math.hypot(x - SUN[0], y - SUN[1]), 0, 1);
    for (let c = 0; c < 3; c++) img[i * 4 + c] = px[i * 4 + c] * a + (ground[c] + (sun[c] - ground[c]) * s) * (1 - a);
    img[i * 4 + 3] = 255;
  } else { for (let c = 0; c < 3; c++) img[i * 4 + c] = a ? px[i * 4 + c] : 0; img[i * 4 + 3] = a * 255; }
}
if (icon) {                                   // the square around the two faces, shrunk by averaging
  const X = 215, Y = 20, S = 690, small = new Uint8Array(icon * icon * 4);
  for (let y = 0; y < icon; y++) for (let x = 0; x < icon; x++) {
    const sum = [0, 0, 0, 0], N = 6;
    for (let v = 0; v < N; v++) for (let u = 0; u < N; u++) {
      const o = (Math.floor(Y + (y + (v + .5) / N) / icon * S) * W + Math.floor(X + (x + (u + .5) / N) / icon * S)) * 4;
      for (let c = 0; c < 4; c++) sum[c] += img[o + c];
    }
    for (let c = 0; c < 4; c++) small[(y * icon + x) * 4 + c] = sum[c] / (N * N);
  }
  writeFileSync(out, png(icon, icon, small));
} else writeFileSync(out, png(W, H, img));
console.log(out);
