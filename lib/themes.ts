import type { ThemeId } from "./types";

export type Theme = {
  id: ThemeId;
  label: string;
  swatch: string; // CSS background for the picker chip
  photo: [number, number, number]; // portrait dot colour
  text: [number, number, number]; // name dot colour
  hues: [number, number][] | null; // firework hue ranges (null = any colour)
  sky: { mid: string; low: string; horizon: string };
  glow: string; // heading glow
  headTop: string;
  headBottom: string;
  rainbow?: boolean; // every drone gets its own moving colour
  original?: boolean; // preserve exact pixel RGB from uploaded photo
};

export const THEMES: Theme[] = [
  {
    id: "original",
    label: "True Color",
    swatch: "linear-gradient(135deg,#ff5f6d,#ffc371,#47cacc,#5b86e5)",
    photo: [255, 255, 255],
    text: [255, 224, 140],
    hues: null,
    sky: { mid: "#05030c", low: "#150b2a", horizon: "#2e164c" },
    glow: "rgba(255,140,210,0.95)",
    headTop: "#ffffff",
    headBottom: "#ffd4ed",
    original: true,
  },
  {
    id: "peach",
    label: "Peach",
    swatch: "#ffc6a5",
    photo: [255, 198, 165],
    text: [255, 176, 72],
    hues: null,
    sky: { mid: "#05030c", low: "#1a0b30", horizon: "#3b1b57" },
    glow: "rgba(255,110,200,0.95)",
    headTop: "#ffffff",
    headBottom: "#ffc2e6",
  },
  {
    id: "pink",
    label: "Pink",
    swatch: "#ff8fd0",
    photo: [255, 150, 215],
    text: [255, 236, 160],
    hues: [[300, 345]],
    sky: { mid: "#0a030c", low: "#2a0b2c", horizon: "#5c1d5a" },
    glow: "rgba(255,80,190,0.95)",
    headTop: "#ffffff",
    headBottom: "#ffb0e0",
  },
  {
    id: "blue",
    label: "Blue",
    swatch: "#8cc8ff",
    photo: [140, 200, 255],
    text: [130, 255, 225],
    hues: [[185, 250]],
    sky: { mid: "#03050f", low: "#0a1736", horizon: "#1b3d73" },
    glow: "rgba(90,170,255,0.95)",
    headTop: "#ffffff",
    headBottom: "#b6dcff",
  },
  {
    id: "gold",
    label: "Gold",
    swatch: "#ffd76a",
    photo: [255, 214, 120],
    text: [255, 244, 205],
    hues: [[28, 56]],
    sky: { mid: "#070402", low: "#241006", horizon: "#5a2d0c" },
    glow: "rgba(255,170,60,0.95)",
    headTop: "#ffffff",
    headBottom: "#ffe2a0",
  },
  {
    id: "rainbow",
    label: "Rainbow",
    swatch: "linear-gradient(90deg,#ff6b6b,#ffd93d,#6bff9e,#5ab0ff,#c77dff)",
    photo: [255, 198, 165],
    text: [255, 244, 205],
    hues: null,
    sky: { mid: "#05030c", low: "#150a2e", horizon: "#2e1a5a" },
    glow: "rgba(200,120,255,0.95)",
    headTop: "#ffffff",
    headBottom: "#e0c8ff",
    rainbow: true,
  },
];

export const themeById = (id: ThemeId): Theme =>
  THEMES.find((t) => t.id === id) ?? THEMES[0];
