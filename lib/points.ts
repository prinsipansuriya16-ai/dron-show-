import type { ArtMode, PointSet } from "./types";

/** Target number of drone pixels for the uploaded photo. */
const TARGET_FILL_PIXELS = 16000;
const TARGET_LINE_PIXELS = 22000;
const MAX_DIM = 180;
const MAX_LINE_POINTS = 14000;

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error("Could not read one of the photos. Try a JPG or PNG."));
    img.src = src;
  });
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function boxBlur(src: Float32Array, w: number, h: number) {
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      let c = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          s += src[yy * w + xx];
          c++;
        }
      }
      out[y * w + x] = s / c;
    }
  }
  return out;
}

/** Compute crisp grid dimensions matching the uploaded image's exact aspect ratio. */
function computeGrid(iw: number, ih: number, targetPixels: number) {
  if (iw >= 32 && ih >= 32 && iw <= MAX_DIM && ih <= MAX_DIM && iw * ih <= targetPixels) {
    return { cols: iw, rows: ih, aspect: ih / iw };
  }
  const rawAspect = ih / iw;
  let cols = Math.round(Math.sqrt(targetPixels / rawAspect));
  let rows = Math.round(cols * rawAspect);
  if (cols > MAX_DIM) {
    cols = MAX_DIM;
    rows = Math.max(32, Math.round(cols * rawAspect));
  }
  if (rows > MAX_DIM) {
    rows = MAX_DIM;
    cols = Math.max(32, Math.round(rows / rawAspect));
  }
  cols = Math.max(32, cols);
  rows = Math.max(32, rows);
  return { cols, rows, aspect: rows / cols };
}

/** Progressive high-quality resample to avoid aliasing on large photos. */
function sampleImage(img: HTMLImageElement, cols: number, rows: number): Uint8ClampedArray {
  let curW = img.naturalWidth || img.width;
  let curH = img.naturalHeight || img.height;
  let src: CanvasImageSource = img;

  while (curW * 0.5 > cols * 1.5 && curH * 0.5 > rows * 1.5) {
    const nw = Math.max(cols, Math.round(curW * 0.5));
    const nh = Math.max(rows, Math.round(curH * 0.5));
    const tmp = document.createElement("canvas");
    tmp.width = nw;
    tmp.height = nh;
    const tctx = tmp.getContext("2d")!;
    tctx.imageSmoothingEnabled = true;
    tctx.imageSmoothingQuality = "high";
    tctx.drawImage(src, 0, 0, nw, nh);
    src = tmp;
    curW = nw;
    curH = nh;
  }

  const c = document.createElement("canvas");
  c.width = cols;
  c.height = rows;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.clearRect(0, 0, cols, rows);
  ctx.imageSmoothingEnabled = curW >= cols && curH >= rows;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, cols, rows);
  return ctx.getImageData(0, 0, cols, rows).data;
}

type Raw = {
  ux: number[];
  uy: number[];
  v: number[];
  r: number[];
  g: number[];
  b: number[];
};

/**
 * Photo -> crisp drone pixel grid.
 * fill: exact pixel grid preserving original RGB colors, aspect ratio, and detail.
 * line: clean outlines (hair, face, shoulders) without cropping.
 */
function imageToPoints(img: HTMLImageElement, mode: ArtMode) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const target = mode === "line" ? TARGET_LINE_PIXELS : TARGET_FILL_PIXELS;
  const { cols, rows, aspect } = computeGrid(iw, ih, target);
  const data = sampleImage(img, cols, rows);
  const total = cols * rows;

  const out: Raw = { ux: [], uy: [], v: [], r: [], g: [], b: [] };

  if (mode === "fill") {
    for (let y = 0; y < rows; y++) {
      const uy = ((y + 0.5) / rows - 0.5) * aspect;
      for (let x = 0; x < cols; x++) {
        const p = (y * cols + x) * 4;
        const a = data[p + 3];
        if (a < 25) continue;

        const af = a / 255;
        const r = Math.round(data[p] * af);
        const g = Math.round(data[p + 1] * af);
        const b = Math.round(data[p + 2] * af);
        const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

        out.ux.push((x + 0.5) / cols - 0.5);
        out.uy.push(uy);
        out.v.push(lum);
        out.r.push(r);
        out.g.push(g);
        out.b.push(b);
      }
    }
    return { raw: out, cols, rows, aspect };
  }

  // Line-art mode: Sobel outlines on smoothed luminance
  const L = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const a = data[i * 4 + 3] / 255;
    L[i] =
      ((0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255) * a;
  }

  const sorted = Float32Array.from(L).sort();
  const lo = sorted[Math.floor(total * 0.04)];
  const hi = sorted[Math.floor(total * 0.97)];
  const range = Math.max(0.15, hi - lo);
  for (let i = 0; i < total; i++) L[i] = clamp01((L[i] - lo) / range);

  const G = boxBlur(L, cols, rows);
  const E = new Float32Array(total);
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      const i = y * cols + x;
      const gx =
        -G[i - cols - 1] - 2 * G[i - 1] - G[i + cols - 1] +
        G[i - cols + 1] + 2 * G[i + 1] + G[i + cols + 1];
      const gy =
        -G[i - cols - 1] - 2 * G[i - cols] - G[i - cols + 1] +
        G[i + cols - 1] + 2 * G[i + cols] + G[i + cols + 1];
      E[i] = Math.sqrt(gx * gx + gy * gy);
    }
  }
  const es = Float32Array.from(E).sort();
  const p98 = Math.max(0.05, es[Math.floor(total * 0.98)]);
  for (let i = 0; i < total; i++) E[i] = clamp01(E[i] / p98);

  const vals = new Float32Array(total);
  const idxs: number[] = [];
  for (let i = 0; i < total; i++) {
    if (data[i * 4 + 3] < 25) continue;
    const e = smoothstep(0.2, 0.68, E[i]);
    const v = e > 0 ? 0.4 + 0.6 * e : 0;
    vals[i] = v;
    if (v > 0.12) idxs.push(i);
  }
  if (idxs.length > MAX_LINE_POINTS) {
    idxs.sort((a, b) => vals[b] - vals[a]);
    idxs.length = MAX_LINE_POINTS;
  }

  for (const i of idxs) {
    const y = Math.floor(i / cols);
    const x = i % cols;
    const p = i * 4;
    const v = vals[i];
    const r0 = data[p];
    const g0 = data[p + 1];
    const b0 = data[p + 2];
    const maxC = Math.max(1, r0, g0, b0);
    // Keep hue from original pixel while ensuring edge lines stay bright enough to read
    const boost = Math.max(1, 180 / maxC) * v;
    out.ux.push((x + 0.5) / cols - 0.5);
    out.uy.push(((y + 0.5) / rows - 0.5) * aspect);
    out.v.push(v);
    out.r.push(Math.min(255, Math.round(r0 * boost)));
    out.g.push(Math.min(255, Math.round(g0 * boost)));
    out.b.push(Math.min(255, Math.round(b0 * boost)));
  }

  return { raw: out, cols, rows, aspect };
}

/** Name text -> dots placed just under the portrait. */
function textToPoints(raw: string, cols: number, aspect: number): Raw {
  const out: Raw = { ux: [], uy: [], v: [], r: [], g: [], b: [] };
  const name = raw.trim().toUpperCase().slice(0, 24);
  if (!name) return out;

  const fs = 100;
  const spacing = fs * 0.2;
  const font = `700 ${fs}px Poppins, Arial, sans-serif`;
  const meas = document.createElement("canvas").getContext("2d")!;
  meas.font = font;
  const chars = Array.from(name);
  const widths = chars.map((ch) => meas.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);

  const cw = Math.ceil(total) + 20;
  const ch = Math.ceil(fs * 1.3);
  const c = document.createElement("canvas");
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.font = font;
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "alphabetic";
  let x = 10;
  chars.forEach((chr, i) => {
    ctx.fillText(chr, x, fs);
    x += widths[i] + spacing;
  });

  const d = ctx.getImageData(0, 0, cw, ch).data;
  let minX = cw, maxX = -1, minY = ch, maxY = -1;
  for (let yy = 0; yy < ch; yy++) {
    for (let xx = 0; xx < cw; xx++) {
      if (d[(yy * cw + xx) * 4 + 3] > 128) {
        if (xx < minX) minX = xx;
        if (xx > maxX) maxX = xx;
        if (yy < minY) minY = yy;
        if (yy > maxY) maxY = yy;
      }
    }
  }
  if (maxX < minX) return out;

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const targetTextH = Math.min(0.11, 0.11 * aspect);
  const k = Math.min(targetTextH / bh, 0.9 / bw);
  const step = Math.max(2, 1 / cols / k);
  const midX = (minX + maxX) / 2;
  const top = aspect / 2 + Math.min(0.06, 0.06 * aspect);

  for (let j = 0; minY + j * step <= maxY; j++) {
    const py = minY + j * step;
    const off = j & 1 ? step / 2 : 0;
    for (let px = minX + off; px <= maxX; px += step) {
      if (d[(Math.round(py) * cw + Math.round(px)) * 4 + 3] > 128) {
        out.ux.push((px - midX) * k);
        out.uy.push(top + (py - minY) * k);
        out.v.push(1);
        out.r.push(255);
        out.g.push(224);
        out.b.push(140);
      }
    }
  }
  return out;
}

export function buildPoints(
  img: HTMLImageElement,
  name: string,
  mode: ArtMode = "fill"
): PointSet {
  const { raw: a, cols, rows, aspect } = imageToPoints(img, mode);
  const b = textToPoints(name, cols, aspect);
  const count = a.ux.length + b.ux.length;
  const ux = new Float32Array(count);
  const uy = new Float32Array(count);
  const v = new Float32Array(count);
  const r = new Uint8Array(count);
  const g = new Uint8Array(count);
  const bCh = new Uint8Array(count);
  const text = new Uint8Array(count);
  let n = 0;
  for (let i = 0; i < a.ux.length; i++, n++) {
    ux[n] = a.ux[i];
    uy[n] = a.uy[i];
    v[n] = a.v[i];
    r[n] = a.r[i];
    g[n] = a.g[i];
    bCh[n] = a.b[i];
    text[n] = 0;
  }
  for (let i = 0; i < b.ux.length; i++, n++) {
    ux[n] = b.ux[i];
    uy[n] = b.uy[i];
    v[n] = b.v[i];
    r[n] = b.r[i];
    g[n] = b.g[i];
    bCh[n] = b.b[i];
    text[n] = 1;
  }
  return { ux, uy, v, r, g, b: bCh, text, count, cols, rows, aspect };
}
