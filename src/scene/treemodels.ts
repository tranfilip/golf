/** Models of all trees and bushes, in several levels of detail. How much room each of them takes is written down in game/woods.ts. */
import * as THREE from "three";
import { hash2 } from "@/game/geom";
import { C, mix, rgb, type RGB } from "@/game/palette";
import type { LookName } from "@/game/woods";
import { MEAN, type Finish } from "./finish";
import { fromShelf } from "./packed";
import { blob, build, dice, lumpy, spun, turned, type Part, type XYZ } from "./shapes";

export type Level = 0 | 1 | 2 | 3;
export const LEVELS = [0, 1, 2, 3] as const;

type Tones = readonly [string, string, string];
const ease = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/**
 * From afar the patterns of finish.ts cannot be seen any more. Models for the distance do without them, which also saves
 * corners, and take over their mean tone, so that nobody sees a tree change.
 */
const grown = (d: Level, finish: Finish): { finish: Finish; tone: RGB } => (d < 2 ? { finish, tone: [1, 1, 1] } : { finish: "plain", tone: [...MEAN[finish]!] });
const times = (a: RGB, b: RGB): RGB => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
/** One storey of a conifer: a skirt with a thick round rim, lighter along the edge where the light catches it. */
const tier = (r: number, h: number, y: number, tones: Tones, turn: number) => (d: Level): Part => {
  const { finish, tone } = grown(d, "needle");
  const [low, mid, top] = tones.map((c) => times(rgb(c), tone));
  return {
    geo: d === 0
      ? turned([[0, h * 0.2], [r * 0.8, 0], [r, h * 0.06], [r * 0.9, h * 0.2], [r * 0.42, h * 0.62], [r * 0.1, h * 0.96], [0, h]], 18)
      : d === 1
        ? spun([[0, h * 0.2], [r * 0.84, 0], [r, h * 0.07], [r * 0.9, h * 0.2], [r * 0.4, h * 0.62], [0, h]], 11)
        : spun([[0, h * 0.15], [r * 0.95, 0.04 * h], [r * 0.45, h * 0.58], [0, h]], d === 2 ? 8 : 6),
    color: tones[1], finish,
    shade: ([, py], [, ny]) => mix(mix(top, mid, ease(y + h * 0.1, y + h * 0.36, py)), low, ease(-0.02, 0.5, -ny)),
    at: [0, y, 0], turn: [(turn % 0.9) * 0.05, turn, (0.4 - (turn % 0.7)) * 0.07],
  };
};
/** One ball of leaves. The others of its tree take light away where they touch it. */
type Ball = { r: number; tall: number; at: XYZ };
const shadeOf = (others: readonly Ball[], [x, y, z]: XYZ): number =>
  others.reduce((left, { r, tall, at }) => {
    const gap = (Math.hypot((x - at[0]) / r, (y - at[1]) / (r * tall), (z - at[2]) / r) - 1) * r;
    // Whatever lies below the middle of the other one gets the most of it.
    return left * (1 - (y < at[1] ? 0.4 : 0.24) * (1 - ease(0, 0.55, gap)));
  }, 1);
/** Round crown with a flat underside, dark below and light on top. No two balls of a tree have quite the same green. */
const crown = (r: number, at: XYZ, tones: Tones, seed: number, tall = 1): Piece => Object.assign((d: Level, others: readonly Ball[] = []): Part => {
  const geo = blob(d === 0 ? (r > 1.2 ? 3 : 2) : d === 3 ? 0 : 1);
  const p = geo.getAttribute("position");
  for (let i = 0; i < p.count; i++) if (p.getY(i) < -0.45) p.setY(i, -0.45 + (p.getY(i) + 0.45) * 0.35);
  const [warm, light] = [dice(seed * 7.1) - 0.5, 0.95 + 0.1 * dice(seed * 3.3)];
  const { finish, tone } = grown(d, "leaf");
  const [low, mid, top] = tones.map((c) => times(rgb(c), tone)).map((c, i): RGB => [c[0] * light * (1 + warm * 0.16), c[1] * light, c[2] * light * (1 - warm * 0.2)].map((v) => v * (i ? 1 : 0.92)) as RGB);
  return {
    geo: lumpy(geo, 0.07, seed), color: tones[1], finish, at, scale: [r, r * tall, r], turn: [0, seed * 1.7, 0],
    shade: (p, [, ny]) => {
      const lit = ((p[1] - at[1]) / (r * tall)) * 0.55 + ny * 0.6;
      const f = shadeOf(others, p);
      return (lit > 0.1 ? mix(mid, top, ease(0.14, 0.72, lit)) : mix(low, mid, ease(-0.5, 0.05, lit))).map((v) => v * f) as RGB;
    },
  };
}, { ball: { r, tall, at } });
/** Trunk that gets wider at the root. It has to reach well into the crown, whose underside is flat. */
const trunk = (r: number, h: number, color: string, at: XYZ = [0, 0, 0], turn: XYZ = [0, 0, 0]) => (d: Level): Part => {
  const { finish, tone } = grown(d, color === C.birchBark ? "birch" : "bark");
  const points = turn[2] || turn[0] ? ([[r, 0], [r * 0.68, h]] as const) : ([[r * 1.6, 0], [r * 1.12, 0.42], [r * 0.9, h * 0.5], [r * 0.72, h]] as const);
  return {
    geo: (d === 0 ? turned(points, 14) : spun(d > 1 ? [points[0], points[points.length - 1]] : points, d === 1 ? 8 : 5)).translate(0, -h / 2, 0),
    color, finish, shade: d < 2 ? undefined : () => times(rgb(color), tone), at: [at[0], at[1] + h / 2 - 0.3, at[2]], turn,
  };
};
const dots = (n: number, r: number, y: number, tall: number, size: number, colors: readonly string[], d: Level): Part[] =>
  Array.from({ length: n }, (_, i) => {
    const a = i * 2.4;
    const v = 0.15 + 0.75 * hash2(i, 5, 3);
    const flat = Math.sqrt(1 - v * v);
    return {
      geo: blob(d === 0 ? 1 : 0), scale: size, color: colors[i % colors.length], finish: "plain",
      at: [Math.cos(a) * r * flat, y + r * tall * v, Math.sin(a) * r * flat] as XYZ,
    };
  });

/** Leaf of a palm: it rises from the top of the trunk, arches over and hangs down at its tip. Seen from both sides. */
const frond = (turn: number, l: number, lift: number, at: XYZ, tones: Tones) => (d: Level): Part => {
  const { finish, tone } = grown(d, "leaf");
  const steps = [6, 5, 4, 3][d];
  const line = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    // Broad soon after its stalk, then it runs out into a point.
    return { x: l * (t - 0.1 * t * t) / 0.9, y: lift * Math.sin(t * 2.1) - 1.15 * t * t, w: 0.42 * Math.sin(Math.PI * Math.min(1, 0.1 + t * 0.9)) ** 0.7 };
  });
  const pos: number[] = [];
  const quad = (a: XYZ, b: XYZ, c: XYZ, e: XYZ) => pos.push(...a, ...b, ...c, ...a, ...c, ...e, ...a, ...c, ...b, ...a, ...e, ...c);
  for (let i = 0; i < steps; i++) {
    const [p, q] = [line[i], line[i + 1]];
    // Folded along its rib.
    for (const s of [1, -1]) quad([p.x, p.y, 0], [q.x, q.y, 0], [q.x, q.y - q.w * 0.45, q.w * s], [p.x, p.y - p.w * 0.45, p.w * s]);
  }
  const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  const [low, mid, top] = tones.map((c) => times(rgb(c), tone));
  return { geo, color: tones[1], finish, at, turn: [0, turn, 0], shade: ([x, , z], [, ny]) => mix(ny < 0 ? low : mid, top, ny < 0 ? 0 : 0.75 * ease(0.5, l, Math.hypot(x - at[0], z - at[2]))) };
};
/** Fronds all around the top of a trunk. */
const fronds = (n: number, at: XYZ, tones: Tones): Piece[] => Array.from({ length: n }, (_, i) => frond((i / n) * 6.283 + (i % 2) * 0.16, 2.62 - (i % 3) * 0.16, 0.95 + (i % 2) * 0.5, at, tones));

type Piece = ((d: Level, others?: readonly Ball[]) => Part) & { ball?: Ball };
/** `near` is the whole tree, `far` the few pieces that make up its shape from a distance. */
type Look = { near: Piece[]; far: Piece[]; dots?: (d: Level) => Part[] };
const S = C.spruce;
const FIR = [S[0], S[2], "#66c385"] as const;
const PINE = "#b0693f";
const CHAR = "#2f2a2b";
const ASH = "#4a4243";
const PALM = ["#2f7c3f", "#4fa647", "#8fd05c"] as const;
const PALM_BARK = "#8f7355";

/** Sizes follow the crowns the ball can hit. */
const LOOKS: Record<LookName, Look> = {
  spruce: {
    near: [trunk(0.34, 2.2, C.barkDark), tier(2.45, 3.3, 1.35, S, 0.2), tier(2.05, 3, 3.2, S, 0.65), tier(1.6, 2.8, 5, S, 1.25), tier(1.1, 2.7, 6.9, S, 0.35)],
    far: [trunk(0.35, 2, C.barkDark), tier(2.4, 4.6, 1.3, S, 0), tier(1.65, 4.9, 4.6, S, 0.6)],
  },
  fir: {
    near: [trunk(0.3, 1.6, C.bark), tier(2.2, 2.9, 0.85, FIR, 0.2), tier(1.7, 2.6, 2.7, FIR, 0.9), tier(1.1, 2.6, 4.5, FIR, 0.4)],
    far: [tier(2.15, 3.9, 0.85, FIR, 0), tier(1.35, 3.5, 3.6, FIR, 0.6)],
  },
  pine: {
    near: [
      trunk(0.3, 7.6, PINE), trunk(0.13, 2.2, PINE, [0.4, 4.2, 0], [0, 0, -0.9]),
      crown(1.9, [0.1, 7.7, 0], C.pine, 11, 0.62), crown(1.35, [-0.8, 6.6, 0.5], C.pine, 12, 0.6), crown(1.15, [1.35, 6.1, -0.2], C.pine, 13, 0.6),
    ],
    far: [trunk(0.32, 7.5, PINE), crown(1.9, [0.2, 7.6, 0], C.pine, 11, 0.66), crown(1.5, [-0.7, 6.6, 0.4], C.pine, 12, 0.62)],
  },
  round: {
    near: [
      trunk(0.36, 4.7, C.bark), trunk(0.16, 2, C.bark, [0.35, 2.4, 0.1], [0.1, 0, -0.75]),
      crown(2.25, [0, 5, 0], C.leaf, 1, 0.9), crown(1.6, [1.35, 6, 0.55], C.leaf, 2, 0.88), crown(1.5, [-1.15, 6.1, -0.7], C.leaf, 3, 0.92),
      crown(1.2, [-0.5, 4.5, 1.5], C.leaf, 4, 0.85), crown(1.15, [0.2, 7.1, 0], C.leaf, 5, 0.85),
    ],
    far: [trunk(0.4, 5, C.bark), crown(2.6, [0, 5.4, 0], C.leaf, 1, 0.95), crown(1.5, [0.6, 7.1, 0.2], C.leaf, 5, 0.9)],
  },
  oak: {
    near: [
      trunk(0.52, 5, C.barkDark), trunk(0.2, 2.4, C.barkDark, [0.5, 2, 0], [0, 0, -0.85]), trunk(0.2, 2.2, C.barkDark, [-0.45, 2.1, 0.2], [0.2, 0, 0.85]),
      crown(2.0, [0, 5.4, 0], C.oak, 21, 0.85), crown(1.7, [1.75, 4.8, 0.3], C.oak, 22, 0.8), crown(1.7, [-1.7, 4.9, -0.2], C.oak, 23, 0.8),
      crown(1.5, [0.2, 4.6, -1.7], C.oak, 24, 0.8), crown(1.4, [-0.2, 4.4, 1.7], C.oak, 25, 0.8), crown(1.35, [0.4, 6.9, 0], C.oak, 26, 0.8),
    ],
    far: [trunk(0.5, 5, C.barkDark), crown(2.2, [-1.3, 5, 0], C.oak, 21, 0.85), crown(2.1, [1.4, 4.9, 0.4], C.oak, 22, 0.85), crown(1.8, [0.2, 6.5, 0.1], C.oak, 26, 0.82)],
  },
  maple: {
    near: [trunk(0.3, 4.6, C.bark), crown(2.0, [0, 5, 0], C.maple, 31, 1.05), crown(1.35, [0.95, 6.3, 0.3], C.maple, 32, 0.95), crown(1.3, [-0.85, 6, -0.5], C.maple, 33, 1)],
    far: [trunk(0.32, 4.8, C.bark), crown(2.1, [-0.2, 5, 0], C.maple, 31, 1.05), crown(1.5, [0.6, 6.4, 0.2], C.maple, 32, 1)],
  },
  cherry: {
    near: [
      trunk(0.3, 4.4, C.barkDark), trunk(0.16, 2, C.barkDark, [0.35, 1.7, 0], [0, 0, -0.8]), trunk(0.15, 1.8, C.barkDark, [-0.3, 1.8, 0.1], [0, 0, 0.8]),
      crown(1.75, [0, 4.6, 0], C.cherry, 41, 0.8), crown(1.35, [1.35, 4.2, 0.3], C.cherry, 42, 0.78), crown(1.35, [-1.3, 4.3, -0.2], C.cherry, 43, 0.78), crown(1.1, [0.1, 5.7, 0.2], C.cherry, 44, 0.8),
    ],
    far: [trunk(0.3, 4.6, C.barkDark), crown(1.7, [-0.9, 4.4, 0], C.cherry, 41, 0.8), crown(1.6, [1, 4.4, 0.2], C.cherry, 42, 0.8), crown(1.3, [0, 5.5, 0], C.cherry, 44, 0.8)],
  },
  poplar: {
    near: [trunk(0.3, 3.6, C.bark), crown(1.35, [0, 4.2, 0], C.poplar, 51, 1.7), crown(1.15, [0.12, 6.8, 0.1], C.poplar, 52, 1.8), crown(0.72, [0, 9.1, 0], C.poplar, 53, 1.7)],
    far: [trunk(0.3, 4.4, C.bark), crown(1.35, [0, 5.8, 0], C.poplar, 51, 3)],
  },
  willow: {
    near: [
      trunk(0.42, 5, C.barkDark), crown(2.35, [0, 5.4, 0], C.willow, 60, 0.72),
      ...Array.from({ length: 9 }, (_, i) => {
        const a = (i / 9) * 6.283;
        return crown(0.72, [Math.cos(a) * 2, 3.7 - (i % 3) * 0.25, Math.sin(a) * 2], C.willow, 61 + i, 2.5);
      }),
    ],
    far: [trunk(0.42, 5, C.barkDark), crown(2.2, [0, 5.3, 0], C.willow, 60, 0.75), crown(1.5, [-1.4, 3.8, 0.3], C.willow, 61, 1.25), crown(1.5, [1.4, 3.7, -0.2], C.willow, 62, 1.25)],
  },
  birch: {
    near: [
      trunk(0.2, 5, C.birchBark),
      ...[1.0, 1.75, 2.35, 3.1].map((y, i): Piece => (d) => ({
        geo: new THREE.CylinderGeometry(0.184 - i * 0.008, 0.192 - i * 0.008, 0.13 + (i % 2) * 0.08, d ? 8 : 14, 1, true), color: C.ink, finish: "plain", at: [0, y, 0],
      })),
      crown(1.5, [0, 5.4, 0], C.birch, 4, 1.3), crown(1.1, [0.55, 7.1, 0.2], C.birch, 5, 1.25), crown(0.9, [-0.6, 6.4, -0.3], C.birch, 6, 1.2),
    ],
    far: [trunk(0.22, 5.4, C.birchBark), crown(1.5, [0, 5.4, 0], C.birch, 4, 1.3), crown(1.1, [0.3, 7.2, 0.1], C.birch, 5, 1.2)],
  },
  olive: {
    near: [
      trunk(0.38, 3.4, C.barkDark), trunk(0.2, 1.9, C.barkDark, [0.35, 1.2, 0], [0, 0, -0.8]), trunk(0.18, 1.7, C.barkDark, [-0.3, 1.3, 0.1], [0.1, 0, 0.8]),
      crown(1.6, [0, 3.8, 0], C.olive, 91, 0.78), crown(1.3, [1.35, 3.4, 0.25], C.olive, 92, 0.76), crown(1.3, [-1.3, 3.5, -0.36], C.olive, 93, 0.78),
      crown(1.05, [0.2, 3.2, 1.35], C.olive, 94, 0.76), crown(1.05, [0.1, 4.9, 0], C.olive, 95, 0.78),
    ],
    far: [trunk(0.38, 3.6, C.barkDark), crown(1.7, [-0.8, 3.6, 0], C.olive, 91, 0.78), crown(1.6, [0.9, 3.6, 0.2], C.olive, 92, 0.78), crown(1.2, [0, 4.7, 0], C.olive, 95, 0.8)],
  },
  bush: {
    near: [crown(1.1, [0, 0.72, 0], C.bush, 6, 0.82), crown(0.8, [0.85, 0.52, 0.35], C.bush, 7, 0.85), crown(0.7, [-0.75, 0.45, 0.3], C.bush, 8, 0.8)],
    far: [crown(1.1, [0, 0.7, 0], C.bush, 6, 0.8), crown(0.8, [0.8, 0.5, 0.3], C.bush, 7, 0.8)],
  },
  blossom: {
    near: [crown(1.05, [0, 0.75, 0], C.bush, 9, 0.85), crown(0.75, [-0.8, 0.5, 0.2], C.bush, 10, 0.85)],
    far: [crown(1.2, [0, 0.7, 0], ["#4fae54", "#6cc65b", "#ff9db3"], 9, 0.78)],
    dots: (d) => dots(d ? 11 : 18, 1.02, 0.72, 0.84, d ? 0.15 : 0.13, ["#ff7f9f", "#ffffff", "#ff7f9f"], d),
  },
  gorse: {
    near: [crown(1.1, [0, 0.72, 0], C.gorse, 96, 0.84), crown(0.8, [0.85, 0.52, 0.3], C.gorse, 97, 0.88), crown(0.72, [-0.8, 0.48, 0.25], C.gorse, 98, 0.86)],
    far: [crown(1.1, [0, 0.7, 0], ["#5b9043", "#93ac45", "#e6c93c"], 96, 0.82), crown(0.8, [0.8, 0.5, 0.3], ["#5b9043", "#93ac45", "#e6c93c"], 97, 0.82)],
    dots: (d) => dots(d ? 14 : 26, 1.08, 0.7, 0.84, d ? 0.17 : 0.14, ["#ffd23e", "#ffc425", "#ffe27a"], d),
  },
  // What the eruption has left of a tree.
  burnt: {
    near: [
      trunk(0.29, 7.1, CHAR), trunk(0.13, 2.2, CHAR, [0.72, 3.2, 0.1], [0.1, 0, -0.85]), trunk(0.12, 1.9, ASH, [-0.62, 4.1, -0.2], [-0.2, 0, 0.8]),
      trunk(0.1, 1.6, CHAR, [0.1, 4.9, 0.55], [0.85, 0, 0.1]), trunk(0.08, 1.3, ASH, [0.42, 5.4, -0.3], [-0.5, 0, -0.7]), trunk(0.09, 1.4, CHAR, [-0.1, 3.5, -0.6], [-0.9, 0, 0]),
    ],
    far: [trunk(0.3, 7.1, CHAR), trunk(0.15, 2.2, CHAR, [0.72, 3.2, 0.1], [0.1, 0, -0.85]), trunk(0.14, 1.9, ASH, [-0.62, 4.1, -0.2], [-0.2, 0, 0.8])],
  },
  palm: {
    near: [
      trunk(0.24, 2.6, PALM_BARK), trunk(0.23, 2.5, PALM_BARK, [0.1, 2.1, 0], [0, 0, -0.07]), trunk(0.2, 2.3, PALM_BARK, [0.3, 4.2, 0], [0, 0, -0.11]),
      ...fronds(10, [0.3, 6.35, 0], PALM),
    ],
    far: [trunk(0.26, 4, PALM_BARK), trunk(0.22, 3, PALM_BARK, [0.25, 3.6, 0], [0, 0, -0.1]), ...fronds(7, [0.3, 6.35, 0], PALM)],
  },
};

/** Together they are so small that their copies stay on the graphics chip from hole to hole and from course to course. */
export const modelOf = (name: LookName, level: Level): THREE.BufferGeometry =>
  fromShelf(`${name}${level}`, () => {
    const look = LOOKS[name];
    const pieces = level < 2 ? look.near : look.far;
    const balls = pieces.flatMap((p) => p.ball ?? []);
    return build([...pieces.map((p) => p(level, balls.filter((b) => b !== p.ball))), ...(level < 2 ? (look.dots?.(level) ?? []) : [])]);
  });
