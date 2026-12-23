/** One palette for the whole 3D world. Colours sit directly on the faces, no textures. */
export const C = {
  sky: "#b4e6f0",
  haze: "#c4e8e0",
  rough: "#62ba4a",
  rough2: "#70c44e",
  rough3: "#56ad48",
  outer: "#86c25c",
  outer2: "#7ab957",
  semi: "#7fcb52",
  fairway: "#97dc5c",
  fringe: "#a9e268",
  green: "#c0f07e",
  tee: "#9be062",
  sand: "#fbe6ac",
  sand2: "#f3d892",
  forest: "#4a9c50",
  wetland: "#64b283",
  field: "#e6cf70",
  path: "#f0d7a4",
  pathEdge: "#d9b67c",
  road: "#bcc3c6",
  roadEdge: "#a2abb0",
  rail: "#a89b8c",
  water: "#2fc6cc",
  water2: "#29b9c6",
  waterDeep: "#1fa3b8",
  foam: "#f6fdf9",
  hill: "#74bd86",
  spruce: ["#1f6f5c", "#2b8566", "#3f9f6b"],
  pine: ["#2d7d58", "#3f9a5e", "#5cb364"],
  leaf: ["#3f9e4c", "#5cb94a", "#84d052"],
  oak: ["#3a8c4a", "#51a748", "#74bf4e"],
  poplar: ["#4c9f4e", "#69b94d", "#92d056"],
  maple: ["#d9772f", "#f0963a", "#f8b84e"],
  cherry: ["#e07fa0", "#f29db8", "#fbc3d2"],
  birch: ["#86bf4a", "#a5d655", "#c4e768"],
  willow: ["#6ea94c", "#8cc452", "#aeda63"],
  bush: ["#34904f", "#4fae54", "#6cc65b"],
  reed: "#7fb24e",
  bark: "#8a5a3c",
  barkDark: "#6f4630",
  birchBark: "#f4eee2",
  stone: ["#8f9a9d", "#aab4b4", "#c6cfcb"],
  petals: ["#ffffff", "#ffd23e", "#ff7f9f", "#a678e2", "#ff5a43"],
  white: "#ffffff",
  ink: "#17322c",
  red: "#e5492f",
  yellow: "#ffc629",
  teal: "#1f9d9a",
  tealDark: "#167c82",
  wood: "#d2945a",
  woodDark: "#a96d40",
  metal: "#cfd8d8",
  metalDark: "#7f8c8e",
  walls: ["#fff6e6", "#ffdfc0", "#f7efdc", "#ffe7a6", "#eef5f0"],
  roofs: ["#e2714f", "#cf6048", "#9db0b5", "#c25b43", "#b5c0bd"],
  glass: "#8fd3e2",
  cloud: "#ffffff",
  skin: "#f6bf95",
  skinDark: "#e79f78",
  cheek: "#f29a80",
  hair: "#c4562a",
  shirt: "#fdf6e6",
  vest: "#1f9d9a",
  vestDark: "#167c82",
  trousers: "#28496b",
  sock: "#e5492f",
  shoe: "#7a4a30",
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
