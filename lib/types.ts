export type ShowItem = {
  id: string;
  src: string; // object URL of the uploaded photo
  name: string; // text shown under the photo (typed by the user)
};

/**
 * Points are stored in "portrait units": 1 unit = portrait width.
 * (0,0) is the centre of the portrait, y grows downward.
 */
export type PointSet = {
  ux: Float32Array;
  uy: Float32Array;
  v: Float32Array; // luminance 0..1
  r: Uint8Array; // original red 0..255
  g: Uint8Array; // original green 0..255
  b: Uint8Array; // original blue 0..255
  text: Uint8Array; // 1 = belongs to the name text
  count: number;
  cols: number; // grid columns
  rows: number; // grid rows
  aspect: number; // rows / cols
};

export type Prepared = { name: string; points: PointSet };

export type ThemeId = "original" | "peach" | "pink" | "blue" | "gold" | "rainbow";
export type ShapeId = "sphere" | "heart" | "star" | "moon";
export type ShapeChoice = ShapeId | "mix"; // mix = a different shape for each photo
export type ArtMode = "fill" | "line";

export type ShowOptions = {
  theme: ThemeId;
  shape: ShapeChoice;
  mode: ArtMode;
};

export const DEFAULT_OPTIONS: ShowOptions = {
  theme: "original",
  shape: "sphere",
  mode: "fill",
};
