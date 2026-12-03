function mulberry32(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Sky = { mid: string; low: string; horizon: string };

const DEFAULT_SKY: Sky = { mid: "#05030c", low: "#1a0b30", horizon: "#3b1b57" };

/** Night sky + stars + city skyline, drawn once and reused every frame. */
export function makeBackground(
  W: number,
  H: number,
  dpr: number,
  sky: Sky = DEFAULT_SKY
): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(W * dpr));
  c.height = Math.max(1, Math.round(H * dpr));
  const g = c.getContext("2d")!;
  g.scale(dpr, dpr);
  const rnd = mulberry32(7);

  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#010104");
  grad.addColorStop(0.55, sky.mid);
  grad.addColorStop(0.84, sky.low);
  grad.addColorStop(1, sky.horizon);
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);

  const stars = Math.floor((W * H) / 2600);
  g.fillStyle = "#fff";
  for (let i = 0; i < stars; i++) {
    const r = rnd() * 0.9 + 0.3;
    g.globalAlpha = 0.15 + rnd() * 0.6;
    g.fillRect(rnd() * W, rnd() * H * 0.82, r, r);
  }
  g.globalAlpha = 1;

  let x = -10;
  while (x < W) {
    const bw = 16 + rnd() * 34;
    const bh = H * (0.025 + rnd() * 0.1);
    g.fillStyle = "#04020a";
    g.fillRect(x, H - bh, bw, bh);
    const rows = Math.floor(bh / 9);
    const cols = Math.floor(bw / 8);
    g.fillStyle = "rgba(255,200,120,0.5)";
    for (let r = 0; r < rows; r++) {
      for (let cc = 0; cc < cols; cc++) {
        if (rnd() < 0.1) g.fillRect(x + 3 + cc * 8, H - bh + 4 + r * 9, 2.5, 3.5);
      }
    }
    x += bw + rnd() * 3;
  }
  return c;
}
