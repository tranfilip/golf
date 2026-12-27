/** What is painted on the sign at the tee: number of the hole, par, length and a small map from the tee up to the green. */
import * as THREE from "three";
import type { Area } from "@/game/course/types";
import { lineLength } from "@/game/geom";
import { C } from "@/game/palette";
import type { HoleWorld } from "@/game/world";
import { formatDistance } from "@/i18n";
import { useSettings } from "@/lib/settings";
import { SIGN } from "./models";
import { shared } from "./skylight";

const H = 640;
const W = Math.round((H * SIGN.w) / SIGN.h);
const FONT = '"Barlow Condensed", "Arial Narrow", sans-serif';
/** Ground of the map from the bottom to the top layer. */
const LAYERS: [Area["k"], string][] = [["water", C.water], ["fairway", C.fairway], ["tee", C.tee], ["green", C.green], ["bunker", C.sand]];

function map(ctx: CanvasRenderingContext2D, world: HoleWorld, x: number, y: number, w: number, h: number): void {
  const { line, pin } = world.hole;
  const tee = line[0];
  // The line from the tee to the pin points up.
  const up = Math.atan2(pin[1] - tee[1], pin[0] - tee[0]);
  const [cos, sin] = [Math.cos(up), Math.sin(up)];
  const turn = (px: number, py: number) => [(px - tee[0]) * sin - (py - tee[1]) * cos, (px - tee[0]) * cos + (py - tee[1]) * sin];
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [px, py] of [...line, pin]) {
    const [a, b] = turn(px, py);
    [x0, x1, y0, y1] = [Math.min(x0, a), Math.max(x1, a), Math.min(y0, b), Math.max(y1, b)];
  }
  const pad = Math.max(16, lineLength(line) * 0.09);
  const k = Math.min(w / (x1 - x0 + 2 * pad), h / (y1 - y0 + 2 * pad));
  const at = (px: number, py: number): [number, number] => {
    const [a, b] = turn(px, py);
    return [x + w / 2 + (a - (x0 + x1) / 2) * k, y + h / 2 - (b - (y0 + y1) / 2) * k];
  };
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 34);
  ctx.clip();
  ctx.fillStyle = C.rough;
  ctx.fillRect(x, y, w, h);
  ctx.lineJoin = "round";
  for (const [kind, color] of LAYERS) {
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    for (const { area } of world.shapes) {
      if (area.k !== kind) continue;
      ctx.beginPath();
      for (const ring of area.r) for (let i = 0; i < ring.length; i += 2) ctx[i ? "lineTo" : "moveTo"](...at(ring[i], ring[i + 1]));
      ctx.closePath();
      ctx.fill("evenodd");
      ctx.stroke();
    }
  }
  ctx.strokeStyle = C.water;
  for (const l of world.course.lines) {
    if (l.k !== "stream") continue;
    ctx.lineWidth = Math.max(5, l.w * k);
    ctx.beginPath();
    for (let i = 0; i < l.p.length; i += 2) ctx[i ? "lineTo" : "moveTo"](...at(l.p[i], l.p[i + 1]));
    ctx.stroke();
  }
  // The way of the ball.
  ctx.strokeStyle = C.white;
  ctx.lineWidth = 7;
  ctx.lineCap = "round";
  ctx.setLineDash([1, 17]);
  ctx.beginPath();
  line.forEach((p, i) => ctx[i ? "lineTo" : "moveTo"](...at(p[0], p[1])));
  ctx.stroke();
  ctx.setLineDash([]);
  const [tx, ty] = at(tee[0], tee[1]);
  ctx.fillStyle = C.white;
  ctx.beginPath();
  ctx.arc(tx, ty, 12, 0, 7);
  ctx.fill();
  const [fx, fy] = at(pin[0], pin[1]);
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(fx, fy);
  ctx.lineTo(fx, fy - 52);
  ctx.stroke();
  ctx.fillStyle = C.red;
  ctx.beginPath();
  ctx.moveTo(fx, fy - 56);
  ctx.lineTo(fx + 38, fy - 41);
  ctx.lineTo(fx, fy - 26);
  ctx.fill();
  ctx.restore();
}

function paint(ctx: CanvasRenderingContext2D, world: HoleWorld, far: string): void {
  const { n, par } = world.hole;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = C.shirt;
  ctx.beginPath();
  ctx.roundRect(0, 0, W, H, 54);
  ctx.fill();
  const split = Math.round(W * 0.55);
  ctx.fillStyle = C.ink;
  ctx.beginPath();
  ctx.roundRect(30, 30, split - 48, H - 60, 34);
  ctx.fill();
  const middle = 30 + (split - 48) / 2;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = C.white;
  ctx.font = `800 400px ${FONT}`;
  ctx.fillText(String(n), middle, 356);
  // Par and length share one line below the number.
  const [a, b] = [`PAR ${par}`, far];
  const gap = 34;
  ctx.font = `800 84px ${FONT}`;
  const [wa, wb] = [ctx.measureText(a).width, ctx.measureText(b).width];
  const left = middle - (wa + gap + wb) / 2;
  ctx.textAlign = "left";
  ctx.fillStyle = C.yellow;
  ctx.fillText(a, left, 540);
  ctx.fillStyle = C.white;
  ctx.fillText(b, left + wa + gap, 540);
  ctx.fillStyle = C.red;
  ctx.beginPath();
  ctx.roundRect(middle - 60, 412, 120, 12, 6);
  ctx.fill();
  map(ctx, world, split, 30, W - split - 30, H - 60);
}

/** The painted face as a mesh, in the frame of the model of the sign. It follows the units chosen in the settings. */
export function signFace(world: HoleWorld): { mesh: THREE.Mesh; dispose(): void } {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  let gone = false;
  const draw = () => {
    if (gone) return;
    const { units, lang } = useSettings.getState();
    paint(ctx, world, formatDistance(world.hole.length, units, lang));
    texture.needsUpdate = true;
  };
  draw();
  const forget = useSettings.subscribe((now, was) => (now.units !== was.units || now.lang !== was.lang) && draw());
  // The first drawing may come before the font.
  void document.fonts?.load(`800 100px "Barlow Condensed"`, "0123456789 PARmyd").then(draw, () => {});
  const material = new THREE.MeshLambertMaterial({ map: texture, transparent: true, emissive: "#ffffff", emissiveMap: texture, emissiveIntensity: 0.4 });
  const geometry = new THREE.PlaneGeometry(SIGN.w, SIGN.h).translate(0, SIGN.y, SIGN.z);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "sign";
  mesh.receiveShadow = true;
  // The face can be read at night, it only stops glowing white.
  mesh.onBeforeRender = () => void material.emissive.copy(shared.uOwn.value);
  mesh.matrixAutoUpdate = false;
  return {
    mesh,
    dispose() {
      gone = true;
      forget();
      texture.dispose();
      material.dispose();
      geometry.dispose();
    },
  };
}
