/**
 * What is printed on a ball. Everything is drawn once into a flat picture that is then wrapped around the ball, so a
 * pattern costs nothing more to draw than a plain ball does.
 *
 * All shapes are laid out on the ball itself, a unit sphere: z points to whoever looks at it, y up and x to the right. The
 * picture has its two poles at the left and at the right end of the ball, where the least is seen of them. So whatever
 * runs over the top of the ball, in the direction it rolls, stays sharp all the way round.
 */
import * as THREE from "three";
import { clamp, hash2 } from "@/game/geom";
import { BALL_DYES, type BallDyeId, type BallLook, type PatternId } from "@/game/outfit";
import { C } from "@/game/palette";

type V = readonly [number, number, number];
type Flat = readonly (readonly [number, number])[];
/** Only what is needed of a canvas. */
export type Canvas2D = Pick<
  CanvasRenderingContext2D,
  "fillStyle" | "strokeStyle" | "lineWidth" | "font" | "textAlign" | "textBaseline" | "fillRect" | "beginPath" | "moveTo" | "lineTo" | "closePath" | "fill" | "stroke" | "save" | "restore" | "translate" | "rotate" | "fillText" | "measureText"
>;

const TURN = Math.PI * 2;
const FRONT: V = [0, 0, 1];
const BACK: V = [0, 0, -1];
const UP: V = [0, 1, 0];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = ([x, y, z]: V): V => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
const angle = (a: V, b: V) => Math.acos(clamp(dot(a, b), -1, 1));

/** The place on the ball for a point of the picture: `u` runs once around it, `v` from its right end to the left one. Both go from 0 to 1. */
export const placeOn = (u: number, v: number): V => {
  const side = Math.sin(v * Math.PI);
  return [Math.cos(v * Math.PI), Math.cos(u * TURN) * side, Math.sin(u * TURN) * side];
};

/** Puts flat shapes onto the ball: x goes to the right and y up as seen from outside, both in radians. `turn` turns the shape to the left. */
function frame(at: V, turn = 0): (x: number, y: number) => V {
  const way = Math.abs(at[1]) > 0.95 ? ([0, 0, -1] as V) : UP;
  const right = unit(cross(way, at));
  const up = cross(at, right);
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return (px, py) => {
    const [x, y] = [px * c - py * s, px * s + py * c];
    const far = Math.hypot(x, y);
    const k = far < 1e-9 ? 1 : Math.sin(far) / far;
    const deep = Math.cos(far);
    return unit([at[0] * deep + (right[0] * x + up[0] * y) * k, at[1] * deep + (right[1] * x + up[1] * y) * k, at[2] * deep + (right[2] * x + up[2] * y) * k]);
  };
}

/** Longest straight piece of an outline in radians. */
const PIECE = 0.04;
class Brush {
  readonly ctx: Canvas2D;
  /** Pixels all the way round. The picture is half as high. */
  readonly size: number;
  constructor(ctx: Canvas2D, size: number) {
    this.ctx = ctx;
    this.size = size;
  }

  all(color: string): void {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(0, 0, this.size, this.size / 2);
  }

  /** Fills an area with corners on the ball. `seal` closes the hairline between neighbours of the same colour. */
  area(corners: readonly V[], color: string, seal = false): void {
    const { ctx, size } = this;
    const out: [number, number][] = [];
    let around = NaN;
    const put = (p: V) => {
      let at = (Math.atan2(p[2], p[1]) / TURN) * size;
      if (!Number.isNaN(around)) at += Math.round((around - at) / size) * size;
      around = at;
      out.push([at, (Math.acos(clamp(p[0], -1, 1)) / Math.PI) * (size / 2)]);
    };
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length];
      // Close to the poles of the picture a short way on the ball is a long one in the picture.
      const thin = Math.max(0.12, Math.hypot(a[1], a[2]));
      const n = Math.max(1, Math.ceil(angle(a, b) / (PIECE * thin)));
      for (let k = 0; k < n; k++) put(unit([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, a[2] + ((b[2] - a[2]) * k) / n]));
    });
    put(corners[0]);
    // Whoever has gone all the way round has a pole inside. The picture ends there, so the area has to go on to its edge.
    if (Math.abs(out[out.length - 1][0] - out[0][0]) > size / 2) {
      const edge = corners.reduce((s, c) => s + c[0], 0) > 0 ? 0 : size / 2;
      out.push([out[out.length - 1][0], edge], [out[0][0], edge]);
    }
    this.fill(out, color, seal);
  }

  /** Fills the band between two lines that run all the way round, neither of them over a pole. */
  belt(one: (t: number) => V, two: (t: number) => V, color: string): void {
    const n = 180;
    const line = (at: (t: number) => V) => {
      let around = NaN;
      return Array.from({ length: n + 3 }, (_, i): [number, number] => {
        const p = at(((i - 1) / n) * TURN);
        let x = (Math.atan2(p[2], p[1]) / TURN) * this.size;
        if (!Number.isNaN(around)) x += Math.round((around - x) / this.size) * this.size;
        around = x;
        return [x, (Math.acos(clamp(p[0], -1, 1)) / Math.PI) * (this.size / 2)];
      });
    };
    const [a, b] = [line(one), line(two)];
    const off = Math.round((a[0][0] - b[0][0]) / this.size) * this.size;
    this.fill([...a, ...b.map(([x, y]): [number, number] => [x + off, y]).reverse()], color, false);
  }

  /** The picture meets itself at its ends, whatever sticks out at one of them comes in at the other. */
  private fill(points: [number, number][], color: string, seal: boolean): void {
    const { ctx, size } = this;
    let [low, high] = [Infinity, -Infinity];
    for (const [x] of points) [low, high] = [Math.min(low, x), Math.max(high, x)];
    ctx.fillStyle = color;
    for (let by = -Math.ceil(high / size) * size; low + by < size + 1; by += size) {
      if (high + by < -1) continue;
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x + by, y) : ctx.moveTo(x + by, y)));
      ctx.closePath();
      ctx.fill();
      if (!seal) continue;
      ctx.strokeStyle = color;
      ctx.lineWidth = size / 1024;
      ctx.stroke();
    }
  }
}

// ---- shapes -------------------------------------------------------------------

const ring = (n: number, r: number, from = 0): [number, number][] => Array.from({ length: n }, (_, i) => [Math.cos(from + (i / n) * TURN) * r, Math.sin(from + (i / n) * TURN) * r]);
const disc = (r: number, wide = 1): [number, number][] => ring(28, r).map(([x, y]) => [x * wide, y]);
/** Soft corners: every corner is replaced by a short curve. */
const softened = (shape: Flat, by: number): [number, number][] =>
  shape.flatMap((p, i) => {
    const [a, b] = [shape[(i + shape.length - 1) % shape.length], shape[(i + 1) % shape.length]];
    const near = (q: readonly [number, number]) => {
      const k = Math.min(0.5, by / Math.hypot(q[0] - p[0], q[1] - p[1]));
      return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
    };
    const [s, e] = [near(a), near(b)];
    return [0, 0.25, 0.5, 0.75, 1].map((t): [number, number] => [
      s[0] * (1 - t) ** 2 + 2 * p[0] * t * (1 - t) + e[0] * t * t, s[1] * (1 - t) ** 2 + 2 * p[1] * t * (1 - t) + e[1] * t * t,
    ]);
  });
const STAR = softened(Array.from({ length: 10 }, (_, i): [number, number] => {
  const [a, r] = [Math.PI / 2 + (i * Math.PI) / 5, i % 2 ? 0.52 : 1];
  return [Math.cos(a) * r, Math.sin(a) * r];
}), 0.16);
/** One leaf of a clover, a heart that stands on its tip. */
const LEAF = Array.from({ length: 36 }, (_, i): [number, number] => {
  const t = (i / 36) * TURN;
  return [(16 * Math.sin(t) ** 3) / 30, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 17) / 30];
});
const STEM: Flat = [[-0.045, 0], [0.045, 0], [0.09, -0.45], [0.2, -0.86], [0.09, -0.93], [-0.02, -0.5]];
const CLOVER: Flat[] = [
  ...[0, 1, 2, 3].map((i) => {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    return LEAF.map(([x, y]): [number, number] => [x * Math.cos(a) - (y + 0.05) * Math.sin(a), x * Math.sin(a) + (y + 0.05) * Math.cos(a)]);
  }),
  STEM,
];

/** Corners of an icosahedron with one of them in front, and the middles of its faces. */
const { TWELVE, TWENTY } = (() => {
  const low = Math.atan(2);
  const at = (down: number, round: number): V => [Math.sin(down) * Math.sin(round), Math.sin(down) * Math.cos(round), Math.cos(down)];
  const corners = [FRONT, ...Array.from({ length: 5 }, (_, i) => at(low, (i * TURN) / 5)), ...Array.from({ length: 5 }, (_, i) => at(Math.PI - low, ((i + 0.5) * TURN) / 5)), BACK];
  const faces: V[] = [];
  const near = (a: V, b: V) => angle(a, b) < 1.2;
  corners.forEach((a, i) => corners.forEach((b, j) => corners.forEach((c, k) => {
    if (i < j && j < k && near(a, b) && near(b, c) && near(a, c)) faces.push(unit([a[0] + b[0] + c[0], a[1] + b[1] + c[1], a[2] + b[2] + c[2]]));
  })));
  return { TWELVE: corners, TWENTY: faces };
})();

type Cell = { at: V; corners: V[] };
/** The ball divided into small hexagons, only twelve of them have five sides. */
const cells = (() => {
  let made: Cell[] | null = null;
  return (): Cell[] => {
    if (made) return made;
    const p = new THREE.IcosahedronGeometry(1, 7).getAttribute("position");
    const all = new Map<string, Cell>();
    for (let i = 0; i < p.count; i += 3) {
      const three = [i, i + 1, i + 2].map((k): V => [p.getX(k), p.getY(k), p.getZ(k)]);
      const middle = unit([three[0][0] + three[1][0] + three[2][0], three[0][1] + three[1][1] + three[2][1], three[0][2] + three[1][2] + three[2][2]]);
      for (const at of three) {
        const key = at.map((v) => Math.round(v * 500)).join();
        if (!all.has(key)) all.set(key, { at: unit(at), corners: [] });
        all.get(key)!.corners.push(middle);
      }
    }
    for (const cell of all.values()) {
      const right = unit(cross(Math.abs(cell.at[1]) > 0.9 ? [1, 0, 0] : UP, cell.at));
      const up = cross(cell.at, right);
      cell.corners.sort((a, b) => Math.atan2(dot(a, up), dot(a, right)) - Math.atan2(dot(b, up), dot(b, right)));
    }
    return (made = [...all.values()]);
  };
})();
/** Large soft spots all over the ball, about -1 to 1. */
const cloudy = ([x, y, z]: V, seed: number) =>
  (Math.sin(3.1 * x + 1.7 * y + seed) + Math.sin(-2.3 * y + 3.7 * z + seed * 2.1) + Math.sin(2.9 * z - 3.3 * x + seed * 0.7) + Math.sin(4.7 * (x + y) - 2.1 * z + seed * 1.3)) / 2.6;

// ---- patterns -----------------------------------------------------------------

type Paint = {
  b: Brush; base: string; ink: string;
  /** The same as `ink` for a print in one colour. */
  second: string; two: boolean;
  /** Whether a shape with this radius stays clear of the small print. */
  free(at: V, r: number): boolean;
};
const put = ({ b }: Paint, at: V, shape: Flat, color: string, scale = 1, turn = 0) => {
  const on = frame(at, turn);
  b.area(shape.map(([x, y]) => on(x * scale, y * scale)), color);
};
/** The same shape all over the ball, every other one in the second colour. */
const strewn = (p: Paint, spots: readonly V[], r: number, draw: (at: V, color: string, turn: number) => void) =>
  spots.filter((at) => p.free(at, r)).forEach((at, i) => draw(at, i % 2 ? p.second : p.ink, (hash2(i, 7, 61) - 0.5) * 0.9));
/** A stripe around the ball, `away` radians beside the great circle that `axis` stands upright on. */
function stripe({ b }: Paint, axis: V, away: number, half: number, color: string): void {
  const u = unit(cross(axis, Math.abs(axis[1]) > 0.9 ? [0, 0, 1] : UP));
  const w = cross(axis, u);
  // Both lines have to go the same way round as the picture does.
  const line = (off: number) => (t: number): V => {
    const [c, s, k] = [Math.cos(t) * Math.cos(off), Math.sin(t) * Math.cos(off), Math.sin(off)];
    return [u[0] * c + w[0] * s + axis[0] * k, u[1] * c + w[1] * s + axis[1] * k, u[2] * c + w[2] * s + axis[2] * k];
  };
  b.belt(line(away - half), line(away + half), color);
}
const RIGHT: V = [1, 0, 0];
const SLANT = Math.SQRT1_2;

const DRAW: Record<PatternId, (p: Paint) => void> = {
  none: () => {},
  /** A line over the top and a dot below, drawn with a pen like many players do. */
  mark(p) {
    const [half, long] = [0.05, 1.2];
    p.b.area([[-half, -long], [half, -long], [half, 0], [half, long], [-half, long], [-half, 0]].map(([x, y]) => frame(UP)(x, y)), p.ink);
    put(p, [0, -1, 0], disc(0.2), p.second);
  },
  /** Patches where a football has its hexagons, with the seams between them. */
  football(p) {
    const seam = (from: V, to: V) => {
      const side = unit(cross(from, to));
      const by = (v: V, k: number) => unit([v[0] + side[0] * k, v[1] + side[1] * k, v[2] + side[2] * k]);
      p.b.area([by(from, -0.011), by(to, -0.011), by(to, 0.011), by(from, 0.011)], p.ink);
    };
    const third = (a: V, b: V) => unit([a[0] * 2 + b[0], a[1] * 2 + b[1], a[2] * 2 + b[2]]);
    // Cutting the corners off an icosahedron makes a football: a five-sided field at each of them, what is left has six sides.
    TWELVE.forEach((a, i) => {
      const near = TWELVE.filter((b) => b !== a && angle(a, b) < 1.2);
      for (const b of near) {
        if (i < TWELVE.indexOf(b)) seam(third(a, b), third(b, a));
        for (const c of near) if (TWELVE.indexOf(b) < TWELVE.indexOf(c) && angle(b, c) < 1.2) seam(third(a, b), third(a, c));
      }
    });
    for (const at of TWENTY) {
      const on = frame(at);
      const toward = TWELVE.reduce((best, c) => (angle(c, at) < angle(best, at) - 1e-6 ? c : best));
      const [x, y] = [dot(toward, on(0.01, 0)) - dot(toward, on(-0.01, 0)), dot(toward, on(0, 0.01)) - dot(toward, on(0, -0.01))];
      const turn = Math.atan2(y, x) + Math.PI / 6;
      put(p, at, softened(ring(6, 0.285, turn), 0.05), p.ink);
      if (p.two) put(p, at, softened(ring(6, 0.17, turn), 0.03), p.second);
    }
  },
  clovers: (p) => strewn(p, [...TWELVE, ...TWENTY].filter((_, i) => i >= 12), 0.2, (at, color, turn) => CLOVER.forEach((part) => put(p, at, part, color, 0.23, turn))),
  stars: (p) => strewn(p, TWENTY, 0.2, (at, color, turn) => put(p, at, STAR, color, 0.235, turn)),
  dots(p) {
    for (const at of TWENTY) if (p.free(at, 0.17)) put(p, at, disc(0.17), p.ink);
    for (const at of TWELVE) if (p.free(at, 0.13)) put(p, at, disc(0.13), p.second);
  },
  /** For putting: along the stripe the ball rolls. */
  stripe(p) {
    stripe(p, RIGHT, 0, 0.085, p.ink);
    if (p.two) for (const s of [-1, 1]) stripe(p, RIGHT, s * 0.165, 0.026, p.second);
  },
  cross(p) {
    // They meet above the front, so that the small print has its place between them.
    stripe(p, [SLANT, 0.5, -0.5], 0, 0.1, p.second);
    stripe(p, [SLANT, -0.5, 0.5], 0, 0.1, p.ink);
  },
  camo(p) {
    for (const { at, corners } of cells()) {
      const jag = (hash2(Math.round(at[0] * 90), Math.round(at[1] * 90 + at[2] * 700), 17) - 0.5) * 0.5;
      const [one, other] = [cloudy(at, 1.3) + jag, cloudy(at, 5.1) - jag];
      const color = one > 0.22 ? p.ink : p.two && other > 0.12 ? p.second : null;
      if (color) p.b.area(corners, color, true);
    }
  },
  checks(p) {
    const { ctx, size } = p.b;
    const [round, high] = [14, 7];
    for (let i = 0; i < round; i++) for (let j = 0; j < high; j++) {
      // Every other square stays in the colour of the ball.
      if ((i + j) % 2) continue;
      ctx.fillStyle = j % 2 ? p.ink : p.second;
      ctx.fillRect(Math.round((i * size) / round), Math.round((j * size) / 2 / high), Math.round(size / round) + 1, Math.round(size / 2 / high) + 1);
    }
  },
  /** White above, red below and a blue wedge from the left, with a thin seam between the three panels. */
  czech(p) {
    const { ctx, size } = p.b;
    const seam = size * 0.004;
    ctx.fillStyle = C.white;
    ctx.fillRect(0, 0, size / 4 - seam, size / 2);
    ctx.fillRect((size * 3) / 4 + seam, 0, size / 4 - seam, size / 2);
    ctx.fillStyle = C.red;
    ctx.fillRect(size / 4 + seam, 0, size / 2 - 2 * seam, size / 2);
    const wedge = (more: number) => {
      const on = frame([-1, 0, 0]);
      return [[0, 1.02 + more], [-1.36 - more * 1.5, 0], [0, -1.02 - more], [1.36 + more * 1.5, 0]].map(([x, y]) => on(x, y));
    };
    p.b.area(wedge(0.035), p.base);
    p.b.area(wedge(0), C.blue);
  },
  smiley(p) {
    for (const s of [-1, 1]) {
      const on = frame(FRONT);
      p.b.area(disc(0.125, 0.68).map(([x, y]) => on(x + s * 0.21, y + 0.19)), p.ink);
      if (p.two) p.b.area(disc(0.1).map(([x, y]) => on(x + s * 0.47, y - 0.09)), p.second);
    }
    const on = frame(FRONT);
    const arc = (r: number, up: number, wide: number) => Array.from({ length: 25 }, (_, i): [number, number] => {
      const a = -Math.PI / 2 + ((i / 24) * 2 - 1) * wide;
      return [Math.cos(a) * r, Math.sin(a) * r + up];
    });
    // A wide smile, a little thinner towards its ends.
    p.b.area([...arc(0.42, 0.06, 1.12), ...arc(0.42, 0.155, 1.0).reverse()].map(([x, y]) => on(x, y)), p.ink);
    for (const s of [-1, 1]) p.b.area(disc(0.045).map(([x, y]) => on(x + s * 0.375, y - 0.1)), p.ink);
  },
};

// ---- small print ----------------------------------------------------------------

/** Height of the capitals of the number and of the initials in radians, and the gap between them. */
const PRINT = { number: 0.2, initials: 0.13, gap: 0.075 };
const FAMILY = '"Barlow Condensed", "Arial Narrow", sans-serif';
/** Share of the size of the font that its capitals are high. */
const CAPITAL = 0.7;
export const PRINT_FONT = `800 40px ${FAMILY}`;
/** These leave no room in front, so the print gets a small clear field of its own. */
const FILLED: readonly PatternId[] = ["football", "stripe", "checks", "camo", "czech"];

function print(b: Brush, at: V, { number, initials, pattern }: BallLook, base: string, ink: string): void {
  const { ctx, size } = b;
  const px = size / TURN;
  const lines = [
    ...(number === null ? [] : [{ text: String(number), high: PRINT.number }]),
    ...(initials ? [{ text: [...initials].join("\u200a"), high: number === null ? PRINT.number * 0.85 : PRINT.initials }] : []),
  ];
  const all = lines.reduce((s, l) => s + l.high, 0) + PRINT.gap * (lines.length - 1);
  const font = (high: number) => `800 ${((high / CAPITAL) * px).toFixed(1)}px ${FAMILY}`;
  if (FILLED.includes(pattern)) {
    const half = Math.max(...lines.map(({ text, high }) => ((ctx.font = font(high)), ctx.measureText(text).width / px / 2))) + 0.08;
    const tall = all / 2 + 0.075;
    const on = frame(at);
    b.area(softened([[-half, -tall], [half, -tall], [half, tall], [-half, tall]], 0.1).map(([x, y]) => on(x, y)), base);
  }
  ctx.save();
  // Up on the ball is to the left in the picture, and to the right on its back.
  const back = at[2] < 0;
  ctx.translate(size * (back ? 0.75 : 0.25), size / 4);
  ctx.rotate(back ? Math.PI / 2 : -Math.PI / 2);
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  let top = -all / 2;
  for (const { text, high } of lines) {
    ctx.font = font(high);
    ctx.fillText(text, 0, (top + high) * px);
    top += high + PRINT.gap;
  }
  ctx.restore();
}

/** Nobody would find a white ball in the snow, so it is orange there. */
const WINTER = "#ff7a1f";
/** How bright a colour looks, from 0 to 1. */
const light = (color: string) => {
  const c = new THREE.Color(color);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
};

/** Colours of a ball as they are printed. */
export function inksOf(look: BallLook, winter: boolean): { base: string; ink: string; second: string; text: string } {
  const orange = winter && look.dye === "white";
  const of = (id: BallDyeId) => (orange && id === "orange" ? C.white : BALL_DYES[id].base);
  const base = orange ? WINTER : BALL_DYES[look.dye].base;
  return { base, ink: of(look.ink), second: of(look.second ?? look.ink), text: light(base) > 0.27 ? C.ink : C.white };
}

/** Middles of the dimples and their radius in radians, see golfball.ts. They are a little darker than the rest. */
export type Dimples = { at: readonly V[]; r: number };

/** Draws the whole skin of a ball into a picture `size` wide and half as high. */
export function paintSkin(ctx: Canvas2D, size: number, look: BallLook, winter: boolean, dimples: Dimples): void {
  const b = new Brush(ctx, size);
  const { base, ink, second, text } = inksOf(look, winter);
  const printed = look.number !== null || look.initials !== "";
  const places = look.pattern === "smiley" ? [BACK] : [FRONT, BACK];
  b.all(base);
  DRAW[look.pattern]({ b, base, ink, second, two: look.second !== null, free: (at, r) => !printed || places.every((p) => angle(p, at) > r + 0.24) });
  if (printed) for (const at of places) print(b, at, look, base, text);
  const hollow = disc(dimples.r);
  for (const at of dimples.at) {
    const on = frame(at);
    b.area(hollow.map(([x, y]) => on(x, y)), "rgb(0 0 0 / 0.09)");
  }
}
