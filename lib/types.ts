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
  v: Float32Array; // intensity 0..1
  text: Uint8Array; // 1 = belongs to the name text
  count: number;
  cols: number; // grid columns used (controls dot size)
};

export type Prepared = { name: string; points: PointSet };

export type ThemeId = "peach" | "pink" | "blue" | "gold" | "rainbow";
export type ShapeId = "sphere" | "heart" | "star" | "moon";
export type ShapeChoice = ShapeId | "mix"; // mix = a different shape for each photo
export type ArtMode = "fill" | "line";

export type ShowOptions = {
  theme: ThemeId;
  shape: ShapeChoice;
  mode: ArtMode;
};

export const DEFAULT_OPTIONS: ShowOptions = {
  theme: "peach",
  shape: "sphere",
  mode: "fill",
};
