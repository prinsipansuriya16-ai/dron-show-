type Spark = {
  x: number; y: number; vx: number; vy: number;
  life: number; max: number;
  color: string; size: number; dash: boolean;
  g: number; drag: number;
};
type Rocket = { x: number; y: number; vx: number; vy: number; hue: number; trail: number };
export type BurstKind = "peony" | "ring" | "willow" | "crackle";

const hsl = (h: number, l = 62) => `hsl(${Math.round(h) % 360},100%,${l}%)`;

/**
 * Background fireworks: rockets fly in from the left / right edges and explode,
 * plus small ambient bursts (peony, ring, willow, crackle).
 */
export class Fireworks {
  private sparks: Spark[] = [];
  private rockets: Rocket[] = [];
  private timer = 0.4;
  private W = 800;
  private H = 600;
  private ranges: [number, number][] | null = null;

  /** Limit firework colours to hue ranges (null = any colour). */
  setPalette(ranges: [number, number][] | null) {
    this.ranges = ranges;
  }

  pickHue() {
    if (!this.ranges) return Math.random() * 360;
    const [a, b] = this.ranges[Math.floor(Math.random() * this.ranges.length)];
    return a + Math.random() * (b - a);
  }

  update(dt: number, W: number, H: number) {
    this.W = W;
    this.H = H;

    this.timer -= dt;
    if (this.timer <= 0) {
      this.launch();
      this.timer = 0.5 + Math.random() * 1.0;
      if (Math.random() < 0.4) {
        const left = Math.random() < 0.5;
        this.burst(
          left ? W * (0.03 + Math.random() * 0.2) : W * (0.77 + Math.random() * 0.2),
          H * (0.12 + Math.random() * 0.5),
          this.pickHue(),
          Math.random() < 0.5 ? "ring" : "peony",
          0.55
        );
      }
    }

    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.vy += H * 0.55 * dt;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.trail -= dt;
      if (r.trail <= 0 && this.sparks.length < 1600) {
        r.trail = 0.014;
        this.sparks.push({
          x: r.x, y: r.y,
          vx: (Math.random() - 0.5) * 24, vy: Math.random() * 28,
          life: 0.5, max: 0.5, color: "rgb(255,196,120)",
          size: 1.5, dash: false, g: H * 0.05, drag: 0.96,
        });
      }
      if (r.vy >= -H * 0.03) {
        this.burst(r.x, r.y, r.hue);
        this.rockets.splice(i, 1);
      }
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      const drag = Math.pow(s.drag, dt * 60);
      s.vx *= drag;
      s.vy = s.vy * drag + s.g * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
  }

  private launch() {
    const { W, H } = this;
    const fromLeft = Math.random() < 0.5;
    this.rockets.push({
      x: fromLeft ? -8 : W + 8,
      y: H * (0.68 + Math.random() * 0.27),
      vx: (fromLeft ? 1 : -1) * W * (0.12 + Math.random() * 0.28),
      vy: -H * (0.5 + Math.random() * 0.28),
      hue: this.pickHue(),
      trail: 0,
    });
  }

  burst(x: number, y: number, hue: number, kind?: BurstKind, scale = 1) {
    const { W, H } = this;
    if (!kind) {
      const r = Math.random();
      kind = r < 0.4 ? "peony" : r < 0.6 ? "ring" : r < 0.8 ? "willow" : "crackle";
    }
    const S = Math.min(W, H) * 0.32 * scale;
    const push = (s: Spark) => {
      if (this.sparks.length < 1800) this.sparks.push(s);
    };

    if (kind === "ring") {
      const n = 46;
      const tilt = 0.55 + Math.random() * 0.4;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        push({
          x, y, vx: Math.cos(a) * S * 0.75, vy: Math.sin(a) * S * 0.75 * tilt,
          life: 1.3, max: 1.3, color: hsl(hue + (i % 2) * (this.ranges ? 18 : 40)), size: 2,
          dash: true, g: H * 0.03, drag: 0.985,
        });
      }
      return;
    }

    const n = kind === "crackle" ? 90 : kind === "willow" ? 60 : 70 + Math.floor(Math.random() * 40);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = S * (0.3 + 0.7 * Math.sqrt(Math.random()));
      const life = kind === "willow" ? 1.8 + Math.random() * 0.8 : kind === "crackle" ? 0.7 + Math.random() * 0.4 : 1.1 + Math.random() * 0.7;
      push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life, max: life,
        color: kind === "willow" ? hsl((this.ranges ? hue : 38) + Math.random() * 12, 66) : hsl(hue + Math.random() * 36 - 18, 60 + Math.random() * 14),
        size: kind === "crackle" ? 1.1 : 1.7,
        dash: false,
        g: H * (kind === "willow" ? 0.2 : 0.1),
        drag: kind === "crackle" ? 0.97 : 0.985,
      });
    }
  }

  /** Call with globalCompositeOperation = "lighter". */
  draw(ctx: CanvasRenderingContext2D) {
    for (const r of this.rockets) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#ffe9c0";
      ctx.beginPath();
      ctx.arc(r.x, r.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const s of this.sparks) {
      const a = Math.max(0, s.life / s.max);
      ctx.globalAlpha = a;
      if (s.dash) {
        const sp = Math.hypot(s.vx, s.vy) || 1;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.size;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x - (s.vx / sp) * 7, s.y - (s.vy / sp) * 7);
        ctx.stroke();
      } else {
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * (0.5 + 0.5 * a), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
}
