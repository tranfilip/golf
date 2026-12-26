/**
 * A real golf ball: dimpled, a little glossy, with whatever the player has printed on it. The dimples are a normal map
 * computed once at the start, so the ball stays round at its edge and costs nothing more to draw. The colours are a second
 * picture, see ballskin.ts. It is only painted again when the player wants another ball.
 */
import * as THREE from "three";
import { smoothstep } from "@/game/geom";
import type { BallLook } from "@/game/outfit";
import { inksOf, paintSkin, placeOn, PRINT_FONT, type Dimples } from "./ballskin";
import { mapFromShelf } from "./packed";

/** Radius of a dimple as an angle, and how steep its wall gets. */
const DIMPLE = 0.128;
const DEPTH = 0.62;
/** Width of the two pictures in pixels in the game, and in the wardrobe where the ball fills the whole screen. */
const SIZE = { game: { normal: 512, color: 1024 }, large: { normal: 1024, color: 2048 } };

/** Evenly spread directions, the corners of a finely divided icosahedron. */
let spread: Dimples | null = null;
function dimples(): Dimples {
  if (spread) return spread;
  const p = new THREE.IcosahedronGeometry(1, 3).getAttribute("position");
  const seen = new Map<string, [number, number, number]>();
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i).normalize();
    seen.set([v.x, v.y, v.z].map((c) => Math.round(c * 200)).join(), [v.x, v.y, v.z]);
  }
  return (spread = { at: [...seen.values()], r: DIMPLE });
}

/** The normals of the ball, row 0 is the bottom of the picture. */
export function skin(w = SIZE.game.normal): Uint8Array<ArrayBuffer> {
  const h = w / 2;
  const normal = new Uint8Array(w * h * 4);
  const dir = new THREE.Vector3();
  const away = new THREE.Vector3();
  const near = new THREE.Vector3();
  const write = (i: number, { x, y, z }: THREE.Vector3) => {
    normal[i] = Math.round((x * 0.5 + 0.5) * 255);
    normal[i + 1] = Math.round((y * 0.5 + 0.5) * 255);
    normal[i + 2] = Math.round((z * 0.5 + 0.5) * 255);
    normal[i + 3] = 255;
  };
  const place = (j: number, k: number) => dir.set(...(placeOn((k + 0.5) / w, 1 - (j + 0.5) / h) as [number, number, number]));
  for (let j = 0, i = 0; j < h; j++) for (let k = 0; k < w; k++, i += 4) write(i, place(j, k));
  /** How close the nearest middle of a dimple has been so far. */
  const best = new Float32Array(w * h).fill(Math.cos(DIMPLE));
  for (const c of dimples().at) {
    near.set(...c);
    const down = Math.acos(Math.min(1, Math.max(-1, c[0])));
    const from = Math.max(0, Math.floor((1 - (down + DIMPLE) / Math.PI) * h) - 1);
    const to = Math.min(h - 1, Math.ceil((1 - (down - DIMPLE) / Math.PI) * h) + 1);
    const wide = Math.sin(DIMPLE) / Math.max(1e-6, Math.sin(down));
    const round = down < DIMPLE || Math.PI - down < DIMPLE || wide >= 1 ? w / 2 : Math.ceil((Math.asin(wide) / (Math.PI * 2)) * w) + 1;
    const middle = Math.round((Math.atan2(c[2], c[1]) / (Math.PI * 2)) * w);
    for (let j = from; j <= to; j++)
      for (let k = middle - round; k < middle + round; k++) {
        const at = j * w + ((k % w) + w) % w;
        const d = near.dot(place(j, ((k % w) + w) % w));
        if (d <= best[at]) continue;
        best[at] = d;
        const off = Math.acos(Math.min(1, d)) / DIMPLE;
        // Inside a hollow the surface leans towards its middle.
        const lean = DEPTH * off * smoothstep((1 - off) / 0.12);
        away.copy(dir).addScaledVector(near, -d).normalize();
        write(at * 4, dir.addScaledVector(away, -lean).normalize());
      }
  }
  return normal;
}

const tuned = <T extends THREE.Texture>(t: T): T => {
  t.wrapS = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
};
const normals = (data: Uint8Array<ArrayBuffer>, w: number) => tuned(new THREE.DataTexture(data, w, w / 2, THREE.RGBAFormat));

type Skin = { texture: THREE.CanvasTexture; paint(look: BallLook): void };
function newSkin(size: number, winter: boolean): Skin {
  const canvas = Object.assign(document.createElement("canvas"), { width: size, height: size / 2 });
  const ctx = canvas.getContext("2d")!;
  const texture = tuned(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  let now = "";
  const paint = (look: BallLook) => {
    const key = JSON.stringify(look);
    if (key === now) return;
    now = key;
    const draw = () => {
      paintSkin(ctx, size, look, winter, dimples());
      texture.needsUpdate = true;
    };
    draw();
    // The font may still be on its way, until then the print is in another one.
    const text = `${look.number ?? ""}${look.initials}`;
    if (text && !document.fonts.check(PRINT_FONT, text)) document.fonts.load(PRINT_FONT, text).then(() => key === now && draw(), () => {});
  };
  return { texture, paint };
}

/** Shared by all balls of the game, one for the snow and one for the rest of the year. They stay for the whole visit. */
const skins = new Map<boolean, Skin>();
let normal: THREE.DataTexture | null = null;

/** A dark ball gives off a little more light of its own, nobody would find it in the grass otherwise. */
const glowOf = (color: string) => {
  const { r, g, b } = new THREE.Color(color);
  return Math.min(2.2, Math.max(1, 0.32 / Math.max(0.01, 0.2126 * r + 0.7152 * g + 0.0722 * b)));
};

export type GolfBall = {
  geometry: THREE.BufferGeometry; material: THREE.MeshPhongMaterial;
  /** Makes it look the way the player wants it. */
  dress(look: BallLook, winter?: boolean): void;
  dispose(): void;
};

/** A ball with a radius of 1. Its front looks along z and its top along y. `large` is for a ball that is seen from very close. */
export function golfBall(large = false): GolfBall {
  const own = large ? { skin: newSkin(SIZE.large.color, false), normal: normals(skin(SIZE.large.normal), SIZE.large.normal) } : null;
  if (!own) normal ??= normals(mapFromShelf("ball", skin), SIZE.game.normal);
  // The poles of the sphere go to its sides, see ballskin.ts.
  const geometry = new THREE.SphereGeometry(1, large ? 96 : 40, large ? 64 : 28).rotateZ(-Math.PI / 2);
  const material = new THREE.MeshPhongMaterial({
    normalMap: own?.normal ?? normal, normalMapType: THREE.ObjectSpaceNormalMap, emissive: "#ffffff", emissiveIntensity: large ? 0.17 : 0.26, fog: false,
    // From close by a white ball must not be so bright that nothing shines on it any more.
    color: large ? "#e9e9e9" : "#ffffff",
  });
  return {
    geometry, material,
    dress(look, winter = false) {
      let s = own?.skin ?? skins.get(winter);
      if (!s) skins.set(winter, (s = newSkin(SIZE.game.color, winter)));
      s.paint(look);
      material.map = material.emissiveMap = s.texture;
      material.emissive.setScalar(glowOf(inksOf(look, winter).base));
      const matte = look.finish === "matte";
      material.specular.set(matte ? "#0b0c0c" : large ? "#a4aaa7" : "#5a5f5c");
      material.shininess = matte ? 6 : large ? 70 : 42;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      own?.skin.texture.dispose();
      own?.normal.dispose();
    },
  };
}
/** How far its front looks up, so that both the print and the line over its top can be seen from behind the player. */
const TILT = 0.7;
const [front, side, top] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const turn = new THREE.Matrix4();
/** The turn of a ball that shows its front to somebody who looks along `yaw`. */
export function facing(out: THREE.Quaternion, yaw: number, tilt = TILT): THREE.Quaternion {
  const [c, s] = [Math.cos(tilt), Math.sin(tilt)];
  const [x, z] = [Math.cos(yaw), -Math.sin(yaw)];
  front.set(-x * c, s, -z * c);
  top.set(x * s, c, z * s);
  return out.setFromRotationMatrix(turn.makeBasis(side.crossVectors(top, front), top, front));
}
