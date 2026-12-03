import type { ShapeId } from "./types";

export const SHAPES: { id: ShapeId; label: string; icon: string }[] = [
  { id: "sphere", label: "Sphere", icon: "●" },
  { id: "heart", label: "Heart", icon: "♥" },
  { id: "star", label: "Star", icon: "★" },
  { id: "moon", label: "Moon", icon: "☾" },
];

/** Order used when "Mix" is selected (one shape per photo). */
export const SHAPE_ORDER: ShapeId[] = ["heart", "sphere", "star", "moon"];

type Inside = (x: number, y: number) => boolean;
type Flat = Exclude<ShapeId, "sphere">;

// 5-point star, tip pointing up (screen coordinates, y grows downward)
const STAR: [number, number][] = [];
for (let i = 0; i < 10; i++) {
  const r = i % 2 === 0 ? 1 : 0.44;
  const a = -Math.PI / 2 + (i * Math.PI) / 5;
  STAR.push([Math.cos(a) * r, Math.sin(a) * r]);
}

function inPoly(x: number, y: number, poly: [number, number][]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

const TESTS: Record<Flat, Inside> = {
  heart: (x, y) => {
    const Y = -y; // flip so the point of the heart faces down on screen
    const a = x * x + Y * Y - 1;
    return a * a * a - x * x * Y * Y * Y <= 0;
  },
  star: (x, y) => inPoly(x, y, STAR),
  moon: (x, y) => {
    // crescent opening to the right
    const inBig = x * x + y * y <= 1;
    const dx = x - 0.4;
    const dy = y + 0.05;
    return inBig && dx * dx + dy * dy > 0.78 * 0.78;
  },
};

const cache = new Map<string, { x: Float32Array; y: Float32Array }>();

/**
 * Exactly `n` points filling a flat shape, normalised so the shape fits
 * inside the unit box (-1..1). Points sit on a hex grid like the portrait.
 */
export function shapePoints(kind: Flat, n: number) {
  const key = `${kind}:${n}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (n <= 0) return { x: new Float32Array(0), y: new Float32Array(0) };

  const inside = TESTS[kind];
  const D = 1.5;
  const scan = (step: number, out?: number[][]) => {
    let c = 0;
    let row = 0;
    for (let y = -D; y <= D; y += step, row++) {
      const off = row & 1 ? step / 2 : 0;
      for (let x = -D + off; x <= D; x += step) {
        if (inside(x, y)) {
          c++;
          if (out) out.push([x, y]);
        }
      }
    }
    return c;
  };

  // find the grid step that gives about n points
  let lo = 0.004;
  let hi = 0.25;
  for (let it = 0; it < 18; it++) {
    const mid = (lo + hi) / 2;
    if (scan(mid) > n) lo = mid;
    else hi = mid;
  }
  const pts: number[][] = [];
  scan(hi, pts);
  if (pts.length === 0) pts.push([0, 0]);

  // pad to exactly n with tiny jitter so nothing is missing
  const base = pts.length;
  while (pts.length < n) {
    const p = pts[Math.floor(Math.random() * base)];
    pts.push([p[0] + (Math.random() - 0.5) * hi * 0.5, p[1] + (Math.random() - 0.5) * hi * 0.5]);
  }
  pts.length = n;

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const sc = Math.max(maxX - minX, maxY - minY) / 2 || 1;

  const xs = new Float32Array(n);
  const ys = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    xs[i] = (pts[i][0] - cx) / sc;
    ys[i] = (pts[i][1] - cy) / sc;
  }
  const res = { x: xs, y: ys };
  if (cache.size > 12) cache.clear();
  cache.set(key, res);
  return res;
}
