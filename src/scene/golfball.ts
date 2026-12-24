/**
 * A real golf ball: white, dimpled, a little glossy, with the line and the dot players draw on it. The dimples are
 * a normal map computed once at the start, so the ball stays round at its edge and costs nothing more to draw.
 */
import * as THREE from "three";
import { smoothstep } from "@/game/geom";
import { C } from "@/game/palette";
import { mapFromShelf } from "./packed";

const W = 512;
const H = 256;
/** Radius of a dimple as an angle, and how steep its wall gets. */
const DIMPLE = 0.128;
const DEPTH = 0.62;

/** Evenly spread directions, the corners of a finely divided icosahedron. */
function centres(): THREE.Vector3[] {
  const p = new THREE.IcosahedronGeometry(1, 3).getAttribute("position");
  const seen = new Map<string, THREE.Vector3>();
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i).normalize();
    seen.set([v.x, v.y, v.z].map((c) => Math.round(c * 200)).join(), v);
  }
  return [...seen.values()];
}

/** Both maps one after the other: first the normals, then the colours. */
export function skin(): Uint8Array<ArrayBuffer> {
  const both = new Uint8Array(W * H * 8);
  const [normal, color] = [both.subarray(0, W * H * 4), both.subarray(W * H * 4)];
  const dimples = centres();
  const [ink, red] = [C.ink, C.red].map((c) => new THREE.Color(c).convertLinearToSRGB().toArray().map((v) => v * 255));
  const dir = new THREE.Vector3();
  const away = new THREE.Vector3();
  for (let j = 0, i = 0; j < H; j++)
    for (let k = 0; k < W; k++, i += 4) {
      // The same way round as in THREE.SphereGeometry, row 0 is the bottom.
      const [phi, theta] = [((k + 0.5) / W) * Math.PI * 2, (1 - (j + 0.5) / H) * Math.PI];
      dir.set(-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta));
      let near = dimples[0];
      let best = -1;
      for (const c of dimples) {
        const d = c.x * dir.x + c.y * dir.y + c.z * dir.z;
        if (d > best) [best, near] = [d, c];
      }
      const off = Math.acos(Math.min(1, best)) / DIMPLE;
      const line = Math.abs(dir.y) < 0.05 && dir.x > 0.35;
      const dot = Math.acos(Math.min(1, -dir.x)) < 0.2;
      const tone = off < 1 ? 232 : 255;
      // Inside a hollow the surface leans towards its middle.
      const lean = off < 1 ? DEPTH * off * smoothstep((1 - off) / 0.12) : 0;
      away.copy(dir).addScaledVector(near, -best).normalize();
      const { x, y, z } = dir.addScaledVector(away, -lean).normalize();
      normal[i] = Math.round((x * 0.5 + 0.5) * 255);
      normal[i + 1] = Math.round((y * 0.5 + 0.5) * 255);
      normal[i + 2] = Math.round((z * 0.5 + 0.5) * 255);
      for (let k = 0; k < 3; k++) color[i + k] = line ? ink[k] : dot ? red[k] : tone;
      normal[i + 3] = color[i + 3] = 255;
    }
  return both;
}

function textures(): { normal: THREE.DataTexture; color: THREE.DataTexture } {
  const both = mapFromShelf("ball", skin);
  const texture = (data: Uint8Array<ArrayBuffer>) => {
    const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
    t.wrapS = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };
  const maps = { normal: texture(both.subarray(0, W * H * 4)), color: texture(both.subarray(W * H * 4)) };
  maps.color.colorSpace = THREE.SRGBColorSpace;
  return maps;
}

let maps: ReturnType<typeof textures> | null = null;

/** Nobody would find a white ball in the snow, so it is orange there. */
const WINTER = "#ff7a1f";
export function dyeBall(material: THREE.MeshPhongMaterial, winter: boolean): void {
  material.color.set(winter ? WINTER : "#ffffff");
  material.emissive.copy(material.color);
}

/** Shape and material of a ball with a radius of 1. The textures are shared and stay for the whole visit. */
export function golfBall(): { geometry: THREE.BufferGeometry; material: THREE.MeshPhongMaterial } {
  maps ??= textures();
  return {
    geometry: new THREE.SphereGeometry(1, 40, 28),
    material: new THREE.MeshPhongMaterial({
      map: maps.color, normalMap: maps.normal, normalMapType: THREE.ObjectSpaceNormalMap,
      specular: "#5a5f5c", shininess: 42, emissive: "#ffffff", emissiveMap: maps.color, emissiveIntensity: 0.26,
      fog: false,
    }),
  };
}
