import type { Prepared, ShapeChoice, ShapeId } from "./types";
import { ASPECT } from "./points";
import { Fireworks } from "./fireworks";
import { makeBackground } from "./background";
import type { Theme } from "./themes";
import { SHAPE_ORDER, shapePoints } from "./shapes";

/**
 * One cycle per photo:
 * 0 swarm flies in and forms the opening shape (sphere, heart, star, moon)
 * 1 shape bursts
 * 2 drones fly to the dotted portrait (+ name)
 * 3 hold / twinkle
 * 4 dissolve, then next photo
 */
const DUR = [4.4, 0.9, 2.7, 4.2, 1.6];
const SPREAD = [0.25, 0.1, 0.3, 0, 0.3]; // per-drone start delay (fraction of phase)
const HOLD = [0.3, 0, 0.08, 0, 0]; // idle tail (fraction of phase)

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const eOut = (t: number) => 1 - Math.pow(1 - t, 3);
const eIn = (t: number) => t * t;
const eInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function makeSprite(r: number, g: number, b: number) {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const x = c.getContext("2d")!;
  const grad = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, "rgba(255,247,238,1)");
  grad.addColorStop(0.22, `rgba(${r},${g},${b},0.9)`);
  grad.addColorStop(0.55, `rgba(${r},${g},${b},0.22)`);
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

const RAINBOW_STEPS = 12;

export class DroneShow {
  onCycleEnd?: () => void;

  private ctx: CanvasRenderingContext2D;
  private W = 0;
  private H = 0;
  private dpr = 1;
  private cx = 0;
  private cy = 0;
  private pw = 0;
  private R = 0;
  private bg: HTMLCanvasElement | null = null;
  private hImg: HTMLCanvasElement | null = null;
  private hx = 0;
  private hy = 0;

  private fw = new Fireworks();
  private sprPhoto: HTMLCanvasElement[] = [];
  private sprText: HTMLCanvasElement = makeSprite(255, 176, 72);
  private sprWhite = makeSprite(255, 255, 255);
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
    this.sprPhoto = theme.rainbow
      ? Array.from({ length: RAINBOW_STEPS }, (_, i) =>
          makeSprite(...hslToRgb((i / RAINBOW_STEPS) * 360, 1, 0.7))
        )
      : [makeSprite(...theme.photo)];
    this.sprText = makeSprite(...theme.text);
    this.fw.setPalette(theme.hues);
  }

  /** Switch colours live, without restarting the show. */
  setTheme(theme: Theme) {
    this.applyTheme(theme);
    if (this.W) {
      this.bg = makeBackground(this.W, this.H, this.dpr, theme.sky);
      this.buildHeading();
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

    this.pw = Math.min(W * 0.92, (H * 0.56) / ASPECT);
    this.cx = W / 2;
    this.cy = H * 0.46;
    this.R = this.pw * 0.36;
    this.bg = makeBackground(W, H, dpr, this.theme.sky);
    this.buildHeading();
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
    this.hy = this.H * 0.085 - ch / 2;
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
    this.phase = 0;
    this.t = 0;
  }

  private advance() {
    const ph = this.phase;
    if (ph === 0) {
      // sphere bursts outward
      for (let i = 0; i < this.n; i++) {
        const x = this.x[i];
        const y = this.y[i];
        this.fx[i] = x;
        this.fy[i] = y;
        const a = Math.atan2(y - this.cy, x - this.cx) + (Math.random() - 0.5) * 0.9;
        const m = (0.25 + Math.random() * 0.8) * this.pw * 0.9;
        this.tx[i] = x + Math.cos(a) * m;
        this.ty[i] = y + Math.sin(a) * m;
      }
      const hue = this.theme.rainbow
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
      for (let i = 0; i < this.n; i++) {
        const a = Math.random() * Math.PI * 2;
        const m = (0.3 + Math.random() * 0.7) * this.pw * 0.7;
        this.tx[i] = this.x[i] + Math.cos(a) * m;
        this.ty[i] = this.y[i] + Math.sin(a) * m - this.pw * 0.3;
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
      const v = pts.v[i];
      const va = 0.22 + 0.78 * v;
      const sz = 0.6 + 0.7 * v;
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
          // flat shape: gentle sway + heartbeat pulse, drones shimmer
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
        A = 0.4 + 0.5 * depth;
        S = 0.5 + 0.15 * depth;
      } else if (ph === 1) {
        const e = eOut(p);
        X = this.fx[i] + (this.tx[i] - this.fx[i]) * e;
        Y = this.fy[i] + (this.ty[i] - this.fy[i]) * e;
        A = 0.7 - 0.1 * e;
        S = 0.55 + 0.35 * e;
      } else if (ph === 2) {
        const px = cx + pts.ux[i] * pw;
        const py = cy + pts.uy[i] * pw;
        const e = eInOut(p);
        const sw = Math.sin(p * Math.PI) * pw * 0.05;
        X = this.fx[i] + (px - this.fx[i]) * e + Math.cos(seed) * sw;
        Y = this.fy[i] + (py - this.fy[i]) * e + Math.sin(seed) * sw;
        A = 0.6 + (va - 0.6) * e;
        S = 0.9 + (sz - 0.9) * e;
      } else if (ph === 3) {
        const px = cx + pts.ux[i] * pw;
        const py = cy + pts.uy[i] * pw;
        X = px + Math.sin(clock * 1.7 + seed * 3) * 0.35;
        Y = py + Math.cos(clock * 1.3 + seed * 5) * 0.35;
        A = va * (0.82 + 0.18 * Math.sin(clock * 3 + seed * 7));
        S = sz;
      } else {
        const px = cx + pts.ux[i] * pw;
        const py = cy + pts.uy[i] * pw;
        const e = eIn(p);
        X = px + (this.tx[i] - px) * e;
        Y = py + (this.ty[i] - py) * e;
        A = va * (1 - e);
        S = sz;
      }
      this.x[i] = X;
      this.y[i] = Y;
      this.alpha[i] = A;
      this.size[i] = S;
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
    const base = (this.pw / pts.cols) * 2.0;
    const multi = this.sprPhoto.length > 1;
    for (let i = 0; i < this.n; i++) {
      const s = base * this.size[i];
      let spr = this.sprPhoto[0];
      if (pts.text[i]) {
        spr = this.sprText;
      } else if (multi) {
        // rainbow: colour follows the drone's position on screen and drifts over time
        const f = (((this.x[i] / this.W) * 0.9 + this.clock * 0.12) % 1 + 1) % 1;
        spr = this.sprPhoto[Math.floor(f * this.sprPhoto.length)];
      }
      ctx.globalAlpha = this.alpha[i];
      ctx.drawImage(spr, this.x[i] - s / 2, this.y[i] - s / 2, s, s);
    }

    // heading sparkles
    if (this.hImg) {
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
}
