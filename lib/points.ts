import type { ArtMode, PointSet } from "./types";

/** Drone grid. More columns = more drones = more detail (but slower). */
export const GRID_COLS = 80; // "fill" mode
export const LINE_COLS = 112; // "line-art" mode (finer grid for thin outlines)
export const ASPECT = 4 / 3; // portrait height / width
const MAX_PHOTO_POINTS = 6500;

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

type Raw = { ux: number[]; uy: number[]; v: number[] };

/**
 * Photo -> dotted "drone" portrait.
 * fill: bright areas become dots, edges are boosted.
 * line: only outlines (hair, face, shoulders) become dots, like line art.
 */
function imageToPoints(img: HTMLImageElement, mode: ArtMode, cols: number): Raw {
  const rows = Math.round(cols * ASPECT);
  const c = document.createElement("canvas");
  c.width = cols;
  c.height = rows;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, cols, rows);

  // cover-fit, biased a bit upward because faces sit in the upper part of a photo
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const s = Math.max(cols / iw, rows / ih);
  const dw = iw * s;
  const dh = ih * s;
  ctx.drawImage(img, (cols - dw) / 2, (rows - dh) * 0.35, dw, dh);

  const data = ctx.getImageData(0, 0, cols, rows).data;
  const total = cols * rows;
  const L = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    L[i] =
      (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255;
  }

  // auto-contrast (percentile stretch) so dark / washed-out photos still work
  const sorted = Float32Array.from(L).sort();
  const lo = sorted[Math.floor(total * 0.04)];
  const hi = sorted[Math.floor(total * 0.97)];
  const range = Math.max(0.15, hi - lo);
  for (let i = 0; i < total; i++) L[i] = clamp01((L[i] - lo) / range);

  // Sobel edges (line mode blurs first so skin texture does not turn into noise)
  const G = mode === "line" ? boxBlur(L, cols, rows) : L;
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
  if (mode === "line") {
    // normalise so the strongest edges are ~1 whatever the photo looks like
    const es = Float32Array.from(E).sort();
    const p98 = Math.max(0.05, es[Math.floor(total * 0.98)]);
    for (let i = 0; i < total; i++) E[i] = clamp01(E[i] / p98);
  } else {
    for (let i = 0; i < total; i++) E[i] = Math.min(1, E[i] * 1.5);
  }

  const vals = new Float32Array(total);
  const idxs: number[] = [];
  const threshold = mode === "line" ? 0.12 : 0.13;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      const dx = (x / cols - 0.5) * 2;
      const dy = (y / rows - 0.5) * 2;
      const d = Math.sqrt(dx * dx * 0.9 + dy * dy * 0.75);
      const vig = 1 - smoothstep(0.8, 1.12, d); // fade at the borders
      let v: number;
      if (mode === "line") {
        const e = smoothstep(0.22, 0.7, E[i]);
        v = e > 0 ? (0.4 + 0.6 * e) * vig : 0;
      } else {
        v = Math.pow(Math.max(L[i] * 0.72, E[i]), 0.9) * vig;
      }
      vals[i] = v;
      if (v > threshold) idxs.push(i);
    }
  }
  if (idxs.length > MAX_PHOTO_POINTS) {
    idxs.sort((a, b) => vals[b] - vals[a]);
    idxs.length = MAX_PHOTO_POINTS;
  }

  const out: Raw = { ux: [], uy: [], v: [] };
  for (const i of idxs) {
    const y = Math.floor(i / cols);
    const x = i % cols;
    const off = y & 1 ? 0.5 : 0; // hex-style offset like a real drone grid
    out.ux.push((x + 0.5 + off) / cols - 0.5 - 0.25 / cols);
    out.uy.push(((y + 0.5) / rows - 0.5) * ASPECT);
    out.v.push(vals[i]);
  }
  return out;
}

/** Name text -> dots placed just under the portrait. */
function textToPoints(raw: string, cols: number): Raw {
  const out: Raw = { ux: [], uy: [], v: [] };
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
  const k = Math.min(0.1 / bh, 0.9 / bw); // portrait units per pixel
  const step = Math.max(2, 1 / cols / k);
  const midX = (minX + maxX) / 2;
  const top = ASPECT / 2 + 0.07;

  for (let j = 0; minY + j * step <= maxY; j++) {
    const py = minY + j * step;
    const off = j & 1 ? step / 2 : 0;
    for (let px = minX + off; px <= maxX; px += step) {
      if (d[(Math.round(py) * cw + Math.round(px)) * 4 + 3] > 128) {
        out.ux.push((px - midX) * k);
        out.uy.push(top + (py - minY) * k);
        out.v.push(1);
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
  const cols = mode === "line" ? LINE_COLS : GRID_COLS;
  const a = imageToPoints(img, mode, cols);
  const b = textToPoints(name, cols);
  const count = a.ux.length + b.ux.length;
  const ux = new Float32Array(count);
  const uy = new Float32Array(count);
  const v = new Float32Array(count);
  const text = new Uint8Array(count);
  let n = 0;
  for (let i = 0; i < a.ux.length; i++, n++) {
    ux[n] = a.ux[i]; uy[n] = a.uy[i]; v[n] = a.v[i]; text[n] = 0;
  }
  for (let i = 0; i < b.ux.length; i++, n++) {
    ux[n] = b.ux[i]; uy[n] = b.uy[i]; v[n] = b.v[i]; text[n] = 1;
  }
  return { ux, uy, v, text, count, cols };
}
