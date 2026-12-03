import type { PointSet, Prepared, ShapeChoice, ShapeId } from "./types";
import { Fireworks } from "./fireworks";
import { makeBackground } from "./background";
import type { Theme } from "./themes";
import { SHAPE_ORDER, shapePoints } from "./shapes";

/**
 * One cycle per photo:
 * 0 swarm flies in and forms the opening shape (sphere, heart, star, moon)
 * 1 shape bursts
 * 2 drones fly to the pixel portrait (+ name)
 * 3 hold crisp pixel image
 * 4 dissolve, then next photo
 */
const DUR = [4.2, 0.85, 2.5, 5.2, 1.5];
const SPREAD = [0.25, 0.1, 0.28, 0, 0.3]; // per-drone start delay (fraction of phase)
const HOLD = [0.28, 0, 0.08, 0, 0]; // idle tail (fraction of phase)

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const eOut = (t: number) => 1 - Math.pow(1 - t, 3);
const eIn = (t: number) => t * t;
const eInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const SPRITE_SZ = 16;

function makeSprite(r: number, g: number, b: number) {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const x = c.getContext("2d")!;
  const grad = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, "rgba(255,250,244,1)");
  grad.addColorStop(0.28, `rgba(${r},${g},${b},0.94)`);
  grad.addColorStop(0.6, `rgba(${r},${g},${b},0.28)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = grad;
  x.fillRect(0, 0, 32, 32);
  return c;
}

function hslToRgb(h: number, sat: number, l: number): [number, number, number] {
  const a = sat * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

export class DroneShow {
  onCycleEnd?: () => void;

  private ctx: CanvasRenderingContext2D;
  private W = 0;
  private H = 0;
  private dpr = 1;
  private cx = 0;
  private cy = 0;
  private pw = 0;
  private ph = 0;
  private R = 0;
  private bg: HTMLCanvasElement | null = null;
  private hImg: HTMLCanvasElement | null = null;
  private hx = 0;
  private hy = 0;

  private fw = new Fireworks();
  private sprText: HTMLCanvasElement = makeSprite(255, 224, 140);
  private sprWhite = makeSprite(255, 255, 255);
  private atlas: HTMLCanvasElement | null = null;
  private atlasCols = 1;
  private atlasIdx = new Uint16Array(0);
  private photoCanvas: HTMLCanvasElement | null = null;
  private glowCanvas: HTMLCanvasElement | null = null;

  private theme: Theme;
  private shapeChoice: ShapeChoice;
  private shapeKind: ShapeId = "sphere";
  private shX: Float32Array = new Float32Array(0);
  private shY: Float32Array = new Float32Array(0);

  private idx = 0;
  private phase = 0;
  private t = 0;
  private clock = 0;
  private raf = 0;
  private last = 0;
  private running = false;

  private n = 0;
  private x = new Float32Array(0);
  private y = new Float32Array(0);
  private fx = new Float32Array(0);
  private fy = new Float32Array(0);
  private tx = new Float32Array(0);
  private ty = new Float32Array(0);
  private delay = new Float32Array(0);
  private seed = new Float32Array(0);
  private alpha = new Float32Array(0);
  private size = new Float32Array(0);
  private sIdx = new Uint32Array(0);

  constructor(
    private canvas: HTMLCanvasElement,
    private items: Prepared[],
    private heading: string,
    theme: Theme,
    shape: ShapeChoice
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.theme = theme;
    this.shapeChoice = shape;
    this.applyTheme(theme);
  }

  private applyTheme(theme: Theme) {
    this.theme = theme;
    this.sprText = makeSprite(...theme.text);
    this.fw.setPalette(theme.hues);
  }

  /** Switch colours live, without restarting the show. */
  setTheme(theme: Theme) {
    this.applyTheme(theme);
    if (this.W) {
      this.bg = makeBackground(this.W, this.H, this.dpr, theme.sky);
      this.buildHeading();
      if (this.items.length) {
        this.buildAtlas();
        this.buildPhotoLayer();
      }
    }
  }

  start() {
    this.resize();
    this.idx = 0;
    this.loadItem();
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  restart() {
    this.idx = 0;
    this.loadItem();
  }

  next() {
    this.idx = (this.idx + 1) % this.items.length;
    this.loadItem();
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = this.canvas.clientWidth || window.innerWidth;
    const H = this.canvas.clientHeight || window.innerHeight;
    this.dpr = dpr;
    this.W = W;
    this.H = H;
    this.canvas.width = Math.round(W * dpr);
    this.canvas.height = Math.round(H * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.bg = makeBackground(W, H, dpr, this.theme.sky);
    this.buildHeading();
    if (this.items.length) {
      this.updateLayout();
      this.buildPhotoLayer();
    }
  }

  private updateLayout() {
    const item = this.items[this.idx];
    const pts = item.points;
    const aspect = pts.aspect || 1;
    const hasHeading = this.heading.trim().length > 0;
    const hasName = item.name.trim().length > 0;

    const topBound = hasHeading ? Math.max(76, this.H * 0.16) : this.H * 0.06;
    const bottomBound = this.H - Math.max(64, this.H * 0.1);
    const availH = Math.max(160, bottomBound - topBound);
    const availW = this.W * 0.92;

    const textExtra = hasName ? Math.min(0.17, 0.17 * aspect) : 0;
    const pw = Math.min(availW, availH / (aspect + textExtra));
    const ph = pw * aspect;
    const totalH = pw * (aspect + textExtra);

    this.pw = pw;
    this.ph = ph;
    this.cx = this.W / 2;
    this.cy = topBound + (availH - totalH) / 2 + ph / 2;
    this.R = Math.min(availW, availH) * 0.34;
  }

  private pointRgb(i: number, pts: PointSet): [number, number, number] {
    if (this.theme.original) {
      return [pts.r[i], pts.g[i], pts.b[i]];
    }
    const v = pts.v[i];
    if (this.theme.rainbow) {
      const hue = (((pts.ux[i] + 0.5) * 360) % 360 + 360) % 360;
      const [rr, gg, bb] = hslToRgb(hue, 0.95, 0.58);
      const hi = Math.pow(v, 2.5) * 0.35;
      return [
        Math.min(255, Math.round(rr * v * (1 - hi) + 255 * hi)),
        Math.min(255, Math.round(gg * v * (1 - hi) + 255 * hi)),
        Math.min(255, Math.round(bb * v * (1 - hi) + 255 * hi)),
      ];
    }
    const [tr, tg, tb] = this.theme.photo;
    const hi = Math.pow(v, 2.4) * 0.35;
    return [
      Math.min(255, Math.round(tr * v * (1 - hi) + 255 * hi)),
      Math.min(255, Math.round(tg * v * (1 - hi) + 255 * hi)),
      Math.min(255, Math.round(tb * v * (1 - hi) + 255 * hi)),
    ];
  }

  private buildAtlas() {
    const pts = this.items[this.idx].points;
    const n = pts.count;
    this.atlasIdx = new Uint16Array(n);

    const keyToSlot = new Map<number, number>();
    const colors: [number, number, number][] = [];

    for (let i = 0; i < n; i++) {
      if (pts.text[i]) continue;
      const [r, g, b] = this.pointRgb(i, pts);
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      let slot = keyToSlot.get(key);
      if (slot === undefined) {
        slot = colors.length;
        keyToSlot.set(key, slot);
        colors.push([
          Math.min(255, (r & 0xf0) + 8),
          Math.min(255, (g & 0xf0) + 8),
          Math.min(255, (b & 0xf0) + 8),
        ]);
      }
      this.atlasIdx[i] = slot;
    }

    const total = Math.max(1, colors.length);
    const cols = Math.ceil(Math.sqrt(total));
    const rows = Math.ceil(total / cols);
    this.atlasCols = cols;

    const c = document.createElement("canvas");
    c.width = cols * SPRITE_SZ;
    c.height = rows * SPRITE_SZ;
    const actx = c.getContext("2d")!;
    const half = SPRITE_SZ / 2;

    for (let s = 0; s < colors.length; s++) {
      const [r, g, b] = colors[s];
      const ox = (s % cols) * SPRITE_SZ;
      const oy = Math.floor(s / cols) * SPRITE_SZ;
      const grad = actx.createRadialGradient(ox + half, oy + half, 0, ox + half, oy + half, half);
      grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
      grad.addColorStop(0.5, `rgba(${r},${g},${b},0.94)`);
      grad.addColorStop(0.82, `rgba(${r},${g},${b},0.3)`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      actx.fillStyle = grad;
      actx.fillRect(ox, oy, SPRITE_SZ, SPRITE_SZ);
    }
    this.atlas = c;
  }

  /**
   * Build an exact 24-bit pixel-LED canvas for the held formation so the uploaded
   * image renders with razor-sharp pixel clarity and zero additive washout.
   */
  private buildPhotoLayer() {
    if (!this.W || !this.items.length) return;
    const pts = this.items[this.idx].points;
    const cols = pts.cols;
    const rows = pts.rows;
    const targetCell = Math.round((this.pw * this.dpr) / cols);
    const cellPx = Math.max(6, Math.min(12, targetCell));

    const cw = cols * cellPx;
    const ch = rows * cellPx;
    const pc = document.createElement("canvas");
    pc.width = cw;
    pc.height = ch;
    const pctx = pc.getContext("2d")!;
    const imgData = pctx.createImageData(cw, ch);
    const buf = imgData.data;

    // Precompute anti-aliased squircle LED pixel mask (sharp pixels + tiny dark drone grid seam)
    const isLine = pts.count - countText(pts) < cols * rows * 0.45;
    const exp = isLine ? 2.0 : 3.0;
    const radius = isLine ? 0.94 : 0.95;
    const aa = Math.max(0.1, 1.5 / cellPx);
    const half = cellPx / 2;
    const mask = new Uint8Array(cellPx * cellPx);
    for (let dy = 0; dy < cellPx; dy++) {
      const ny = Math.abs(dy + 0.5 - half) / half;
      for (let dx = 0; dx < cellPx; dx++) {
        const nx = Math.abs(dx + 0.5 - half) / half;
        const d = Math.pow(Math.pow(nx, exp) + Math.pow(ny, exp), 1 / exp);
        const a = clamp01((radius + aa * 0.45 - d) / aa);
        mask[dy * cellPx + dx] = Math.round(a * 255);
      }
    }

    for (let i = 0; i < pts.count; i++) {
      if (pts.text[i]) continue;
      const gx = Math.round((pts.ux[i] + 0.5) * cols - 0.5);
      const gy = Math.round((pts.uy[i] / pts.aspect + 0.5) * rows - 0.5);
      if (gx < 0 || gx >= cols || gy < 0 || gy >= rows) continue;

      const [r, g, b] = this.pointRgb(i, pts);
      const baseX = gx * cellPx;
      const baseY = gy * cellPx;

      for (let dy = 0; dy < cellPx; dy++) {
        const rowOff = (baseY + dy) * cw + baseX;
        const mOff = dy * cellPx;
        for (let dx = 0; dx < cellPx; dx++) {
          const p = (rowOff + dx) * 4;
          buf[p] = r;
          buf[p + 1] = g;
          buf[p + 2] = b;
          buf[p + 3] = mask[mOff + dx];
        }
      }
    }

    pctx.putImageData(imgData, 0, 0);
    this.photoCanvas = pc;

    // Soft atmospheric glow pass (drawn behind the crisp pixel layer)
    const gw = Math.max(32, Math.round(cw / 4));
    const gh = Math.max(32, Math.round(ch / 4));
    const gc = document.createElement("canvas");
    gc.width = gw;
    gc.height = gh;
    const gctx = gc.getContext("2d")!;
    gctx.imageSmoothingEnabled = true;
    gctx.imageSmoothingQuality = "high";
    gctx.drawImage(pc, 0, 0, gw, gh);
    this.glowCanvas = gc;
  }

  private buildHeading() {
    this.hImg = null;
    const text = this.heading.trim();
    if (!text) return;
    const m = document.createElement("canvas").getContext("2d")!;
    let fs = Math.max(26, Math.min(46, this.W * 0.095));
    const fam = `Pacifico, "Brush Script MT", cursive`;
    m.font = `${fs}px ${fam}`;
    const w0 = m.measureText(text).width;
    if (w0 > this.W * 0.9) fs *= (this.W * 0.9) / w0;
    m.font = `${fs}px ${fam}`;
    const tw = m.measureText(text).width;
    const pad = 30;
    const cw = tw + pad * 2;
    const ch = fs * 2.2;
    const c = document.createElement("canvas");
    c.width = Math.ceil(cw * this.dpr);
    c.height = Math.ceil(ch * this.dpr);
    const g = c.getContext("2d")!;
    g.scale(this.dpr, this.dpr);
    g.font = `${fs}px ${fam}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    const grad = g.createLinearGradient(0, 0, 0, ch);
    grad.addColorStop(0, this.theme.headTop);
    grad.addColorStop(1, this.theme.headBottom);
    g.fillStyle = grad;
    g.shadowColor = this.theme.glow;
    g.shadowBlur = 26;
    g.fillText(text, cw / 2, ch / 2);
    g.shadowBlur = 8;
    g.fillText(text, cw / 2, ch / 2);
    this.hImg = c;
    this.hx = (this.W - cw) / 2;
    this.hy = this.H * 0.08 - ch / 2;
  }

  private loadItem() {
    const pts = this.items[this.idx].points;
    const n = pts.count;
    this.n = n;
    this.x = new Float32Array(n);
    this.y = new Float32Array(n);
    this.fx = new Float32Array(n);
    this.fy = new Float32Array(n);
    this.tx = new Float32Array(n);
    this.ty = new Float32Array(n);
    this.delay = new Float32Array(n);
    this.seed = new Float32Array(n);
    this.alpha = new Float32Array(n);
    this.size = new Float32Array(n);
    this.sIdx = new Uint32Array(n);

    for (let i = 0; i < n; i++) this.sIdx[i] = i;
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = this.sIdx[i];
      this.sIdx[i] = this.sIdx[j];
      this.sIdx[j] = tmp;
    }
    for (let i = 0; i < n; i++) {
      const left = Math.random() < 0.5;
      this.x[i] = left
        ? -this.W * (0.05 + Math.random() * 0.35)
        : this.W * (1.05 + Math.random() * 0.35);
      this.y[i] = this.H * (0.3 + Math.random() * 0.6);
      this.fx[i] = this.x[i];
      this.fy[i] = this.y[i];
      this.delay[i] = Math.random();
      this.seed[i] = Math.random() * Math.PI * 2;
    }
    this.shapeKind =
      this.shapeChoice === "mix"
        ? SHAPE_ORDER[this.idx % SHAPE_ORDER.length]
        : this.shapeChoice;
    if (this.shapeKind !== "sphere") {
      const sp = shapePoints(this.shapeKind, n);
      this.shX = sp.x;
      this.shY = sp.y;
    }

    this.updateLayout();
    this.buildAtlas();
    this.buildPhotoLayer();

    this.phase = 0;
    this.t = 0;
  }

  private advance() {
    const ph = this.phase;
    if (ph === 0) {
      for (let i = 0; i < this.n; i++) {
        const x = this.x[i];
        const y = this.y[i];
        this.fx[i] = x;
        this.fy[i] = y;
        const a = Math.atan2(y - this.cy, x - this.cx) + (Math.random() - 0.5) * 0.9;
        const m = (0.25 + Math.random() * 0.8) * Math.min(this.pw, this.ph) * 0.95;
        this.tx[i] = x + Math.cos(a) * m;
        this.ty[i] = y + Math.sin(a) * m;
      }
      const hue = this.theme.rainbow || this.theme.original
        ? Math.random() * 360
        : this.theme.hues
          ? this.fw.pickHue()
          : 25;
      this.fw.burst(this.cx, this.cy, hue, "peony", 1.25);
    } else if (ph === 1) {
      for (let i = 0; i < this.n; i++) {
        this.fx[i] = this.x[i];
        this.fy[i] = this.y[i];
      }
    } else if (ph === 3) {
      const scatterScale = Math.min(this.pw, this.ph) * 0.7;
      for (let i = 0; i < this.n; i++) {
        const a = Math.random() * Math.PI * 2;
        const m = (0.3 + Math.random() * 0.7) * scatterScale;
        this.tx[i] = this.x[i] + Math.cos(a) * m;
        this.ty[i] = this.y[i] + Math.sin(a) * m - scatterScale * 0.4;
      }
    } else if (ph === 4) {
      this.idx = (this.idx + 1) % this.items.length;
      const wrapped = this.idx === 0;
      this.loadItem();
      if (wrapped) this.onCycleEnd?.();
      return;
    }
    this.phase = ph + 1;
    this.t = 0;
  }

  private frame = (ts: number) => {
    if (!this.running) return;
    const dt = Math.min(0.05, (ts - this.last) / 1000 || 0.016);
    this.last = ts;
    this.update(dt);
    this.draw();
    this.raf = requestAnimationFrame(this.frame);
  };

  private update(dt: number) {
    this.clock += dt;
    this.t += dt;
    this.fw.update(dt, this.W, this.H);
    if (this.t >= DUR[this.phase]) this.advance();

    const ph = this.phase;
    const tn = this.t / DUR[ph];
    const win = 1 - SPREAD[ph] - HOLD[ph];
    const { cx, cy, pw, R, H, clock } = this;
    const pts = this.items[this.idx].points;
    const ang = clock * 0.8;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);

    for (let i = 0; i < this.n; i++) {
      const p = clamp01((tn - this.delay[i] * SPREAD[ph]) / win);
      const seed = this.seed[i];
      let X = 0, Y = 0, A = 1, S = 1;

      if (ph === 0) {
        const k = this.sIdx[i];
        let sx: number;
        let sy: number;
        let depth: number;
        if (this.shapeKind === "sphere") {
          const yy = 1 - (2 * (k + 0.5)) / this.n;
          const rr = Math.sqrt(Math.max(0, 1 - yy * yy));
          const th = k * 2.39996323;
          const x3 = Math.cos(th) * rr;
          const z3 = Math.sin(th) * rr;
          const xr = x3 * ca + z3 * sa;
          const zr = -x3 * sa + z3 * ca;
          sx = cx + xr * R;
          sy = cy + yy * R + zr * R * 0.1;
          depth = (zr + 1) / 2;
        } else {
          const x0 = this.shX[k];
          const y0 = this.shY[k];
          const sway = Math.sin(clock * 1.2) * 0.08;
          const rx = x0 * Math.cos(sway) - y0 * Math.sin(sway);
          const ry = x0 * Math.sin(sway) + y0 * Math.cos(sway);
          const pulse = 1 + 0.035 * Math.sin(clock * 5);
          sx = cx + rx * R * 1.05 * pulse;
          sy = cy + ry * R * 1.05 * pulse;
          depth = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(clock * 3 + seed * 2));
        }
        const e = eOut(p);
        const wob = Math.sin(p * Math.PI) * H * 0.07;
        X = this.fx[i] + (sx - this.fx[i]) * e + Math.cos(seed) * wob;
        Y = this.fy[i] + (sy - this.fy[i]) * e + Math.sin(seed) * wob;
        A = 0.45 + 0.5 * depth;
        S = 0.7 + 0.25 * depth;
      } else if (ph === 1) {
        const e = eOut(p);
        X = this.fx[i] + (this.tx[i] - this.fx[i]) * e;
        Y = this.fy[i] + (this.ty[i] - this.fy[i]) * e;
        A = 0.85 - 0.15 * e;
        S = 0.75 + 0.35 * e;
      } else if (ph === 2) {
        const px = cx + pts.ux[i] * pw;
        const py = cy + pts.uy[i] * pw;
        const e = eInOut(p);
        const sw = Math.sin(p * Math.PI) * pw * 0.045;
        X = this.fx[i] + (px - this.fx[i]) * e + Math.cos(seed) * sw;
        Y = this.fy[i] + (py - this.fy[i]) * e + Math.sin(seed) * sw;
        A = 0.85 + 0.15 * e;
        S = 1.05 - 0.15 * e;
      } else if (ph === 3) {
        // Hold rock-steady on the pixel grid for maximum image clarity
        X = cx + pts.ux[i] * pw;
        Y = cy + pts.uy[i] * pw;
        A = pts.text[i] ? 0.88 + 0.12 * Math.sin(clock * 3 + seed * 5) : 1;
        S = 1;
      } else {
        const px = cx + pts.ux[i] * pw;
        const py = cy + pts.uy[i] * pw;
        const e = eIn(p);
        X = px + (this.tx[i] - px) * e;
        Y = py + (this.ty[i] - py) * e;
        A = 1 - e;
        S = 1;
      }
      this.x[i] = X;
      this.y[i] = Y;
      this.alpha[i] = A;
      this.size[i] = S;
    }
  }

  private drawDrones(
    pts: PointSet,
    base: number,
    photoOpacity: number,
    pilotGlow: number,
    composite: GlobalCompositeOperation,
    skipText = false
  ) {
    const ctx = this.ctx;
    const atlas = this.atlas;
    const aCols = this.atlasCols;
    ctx.globalCompositeOperation = composite;
    let lastAlpha = -1;

    for (let i = 0; i < this.n; i++) {
      const isText = pts.text[i] === 1;
      if (isText && skipText) continue;
      if (!isText && photoOpacity <= 0.01) continue;

      const s = base * this.size[i];
      const a = this.alpha[i] * (isText ? 1 : photoOpacity);
      if (a <= 0.01) continue;

      if (Math.abs(a - lastAlpha) > 0.025) {
        ctx.globalAlpha = a;
        lastAlpha = a;
      }

      if (isText || !atlas) {
        ctx.drawImage(this.sprText, this.x[i] - s / 2, this.y[i] - s / 2, s, s);
      } else {
        const slot = this.atlasIdx[i];
        const sx = (slot % aCols) * SPRITE_SZ;
        const sy = Math.floor(slot / aCols) * SPRITE_SZ;
        ctx.drawImage(atlas, sx, sy, SPRITE_SZ, SPRITE_SZ, this.x[i] - s / 2, this.y[i] - s / 2, s, s);

        // Keep dark-pixel drones visible as subtle nav lights during opening shape/burst
        if (pilotGlow > 0.01 && pts.v[i] < 0.25) {
          ctx.globalAlpha = a * pilotGlow * (1 - pts.v[i] * 3);
          const ps = s * 0.65;
          ctx.drawImage(this.sprWhite, this.x[i] - ps / 2, this.y[i] - ps / 2, ps, ps);
          ctx.globalAlpha = a;
          lastAlpha = a;
        }
      }
    }
  }

  private draw() {
    const ctx = this.ctx;
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    if (this.bg) ctx.drawImage(this.bg, 0, 0, this.W, this.H);
    else {
      ctx.fillStyle = "#05030a";
      ctx.fillRect(0, 0, this.W, this.H);
    }

    ctx.globalCompositeOperation = "lighter";
    this.fw.draw(ctx);

    const pts = this.items[this.idx].points;
    const cell = this.pw / pts.cols;
    const ph = this.phase;
    const tn = this.t / DUR[ph];

    if (ph === 0 || ph === 1) {
      this.drawDrones(pts, cell * 1.45, 1, 0.42, "lighter");
    } else if (ph === 2) {
      const layerAlpha = clamp01((tn - 0.86) / 0.14);
      const droneAlpha = 1 - layerAlpha;
      const pilotGlow = clamp01(1 - tn * 2.2) * 0.4;
      const comp: GlobalCompositeOperation = tn < 0.2 ? "lighter" : "source-over";
      if (droneAlpha > 0.01) {
        this.drawDrones(pts, cell * 1.25, droneAlpha, pilotGlow, comp, true);
      }
      if (layerAlpha > 0.01) {
        this.drawPhotoLayer(layerAlpha);
      }
      this.drawTextOnly(pts, cell * 1.35);
    } else if (ph === 3) {
      this.drawPhotoLayer(1);
      this.drawTextOnly(pts, cell * 1.35);
    } else {
      const layerFade = clamp01(1 - tn / 0.14);
      if (layerFade > 0.01) {
        this.drawPhotoLayer(layerFade);
      }
      this.drawDrones(pts, cell * 1.3, 1 - layerFade * 0.7, 0.2 * tn, "source-over", true);
      this.drawTextOnly(pts, cell * 1.35);
    }

    // heading sparkles
    if (this.hImg) {
      ctx.globalCompositeOperation = "lighter";
      const hw = this.hImg.width / this.dpr;
      const hh = this.hImg.height / this.dpr;
      const spots = [[-0.5, -0.3], [0.45, -0.4], [0.1, 0.45], [-0.25, 0.4], [0.5, 0.25], [-0.05, -0.5]];
      spots.forEach(([ox, oy], i) => {
        const tw = 0.5 + 0.5 * Math.sin(this.clock * 2.2 + i * 1.7);
        const s = 8 + 12 * tw;
        ctx.globalAlpha = 0.25 + 0.75 * tw;
        ctx.drawImage(this.sprWhite, this.hx + hw / 2 + ox * hw * 0.8 - s / 2, this.hy + hh / 2 + oy * hh * 0.8 - s / 2, s, s);
      });
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    if (this.hImg) {
      ctx.drawImage(this.hImg, this.hx, this.hy, this.hImg.width / this.dpr, this.hImg.height / this.dpr);
    }
  }

  private drawPhotoLayer(alpha: number) {
    if (!this.photoCanvas) return;
    const ctx = this.ctx;
    const x = this.cx - this.pw / 2;
    const y = this.cy - this.ph / 2;

    if (this.glowCanvas) {
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = 0.22 * alpha;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.glowCanvas, x, y, this.pw, this.ph);
    }

    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.photoCanvas, x, y, this.pw, this.ph);
  }

  private drawTextOnly(pts: PointSet, base: number) {
    const ctx = this.ctx;
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < this.n; i++) {
      if (!pts.text[i]) continue;
      const s = base * this.size[i];
      ctx.globalAlpha = this.alpha[i];
      ctx.drawImage(this.sprText, this.x[i] - s / 2, this.y[i] - s / 2, s, s);
    }
  }
}

function countText(pts: PointSet) {
  let c = 0;
  for (let i = pts.count - 1; i >= 0; i--) {
    if (pts.text[i]) c++;
    else break;
  }
  return c;
}
