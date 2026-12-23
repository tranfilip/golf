/** One palette for the whole 3D world. Colours sit directly on the faces, no textures. */
export const C = {
  sky: "#bfe6ee",
  haze: "#c9e6dc",
  rough: "#6cb84c",
  outer: "#8fbf62",
  semi: "#80c655",
  fairway: "#98d861",
  fairway2: "#8cce58",
  fringe: "#a5df6c",
  green: "#c2ee86",
  green2: "#b6e67a",
  tee: "#93d865",
  sand: "#f7e4b0",
  sand2: "#efd79a",
  forest: "#4f9c4c",
  wetland: "#6fb488",
  field: "#dccf7c",
  path: "#ead3a8",
  road: "#b9bfc0",
  rail: "#a89b8c",
  water: "#3cc8c6",
  water2: "#34bcbf",
  waterDeep: "#28a9b4",
  foam: "#f4fbf6",
  hill: "#7db783",
  spruce: ["#2c7a57", "#37895d", "#469b63"],
  leaf: ["#4fa246", "#67b64c", "#86cb58"],
  birch: ["#8cc152", "#a6d15f", "#bfe06f"],
  bush: ["#3f9350", "#55a855", "#6dbb5a"],
  bark: "#8a5a3c",
  birchBark: "#f1ece0",
  white: "#ffffff",
  ink: "#17322c",
  red: "#e5492f",
  yellow: "#ffc629",
  wood: "#c98b55",
  woodDark: "#a66c3f",
  walls: ["#fff6e6", "#ffdfc0", "#f7efdc", "#ffe7a6", "#eef5f0"],
  roofs: ["#e2714f", "#cf6048", "#9db0b5", "#c25b43", "#b5c0bd"],
  cloud: "#fbfdfb",
} as const;

export type RGB = [number, number, number];

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** Hex colour in the linear space that Three.js expects in vertex colours. */
export function rgb(hex: string): RGB {
  const n = Number.parseInt(hex.slice(1), 16);
  return [toLinear((n >> 16) / 255), toLinear(((n >> 8) & 255) / 255), toLinear((n & 255) / 255)];
}
export const shade = (c: RGB, f: number): RGB => [c[0] * f, c[1] * f, c[2] * f];
export const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t,
];
