/**
 * Everything that is lit at night. None of it is a light for the graphics chip: the ground gets a map of where the light
 * falls, bulbs and windows are bright meshes and every bulb has a soft halo. All together three draw calls, and one more
 * for the glass of the lanterns, which can be seen through by day.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Decor } from "@/game/decor";
import type { Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { forGood } from "./chip";
import { CLUBHOUSE_PANES } from "./models";
import { brightMaterial, build, chunk, turned } from "./shapes";
import { shared, sky } from "./skylight";

/** Turns a model around and puts it on its place on the course. */
export const at = (x: number, y: number, z: number, turn: number, s = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, z, -y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(s, s, s));

/** Where the clubhouse stands, null when it is out of the picture. The terrace of the model looks towards +z. */
export function houseAt(world: HoleWorld, terrain: Terrain): THREE.Matrix4 | null {
  const h = world.house;
  if (!h || h.x <= world.view[0] || h.x >= world.view[2] || h.y <= world.view[1] || h.y >= world.view[3]) return null;
  let low = Infinity;
  for (const [dx, dy] of [[0, 0], [9, 7], [-9, 7], [9, -7], [-9, -7]]) low = Math.min(low, terrain.heightAt(h.x + dx, h.y + dy));
  return at(h.x, h.y, low + 0.05, h.yaw + Math.PI / 2);
}

/** Middle of the glass of a lantern in the frame of its model. */
const BULB = new THREE.Vector3(0.62, 2.07, 0);
export const lanternsOf = (decor: Decor, terrain: Terrain) => decor.lanterns.map((p) => at(p.x, p.y, terrain.heightAt(p.x, p.y) - 0.03, p.turn, p.s));

/** Light on the ground, one point for each metre: warm light of lanterns and windows in red, white light over the tee and the green in green. */
export function lightMap(world: HoleWorld, terrain: Terrain, decor: Decor): THREE.DataTexture {
  const { w, h, x: x0, y: y0 } = terrain.shore;
  const data = new Uint8Array(w * h * 2);
  const shine = (x: number, y: number, core: number, reach: number, strength: number, channel: 0 | 1) => {
    const [cx, cy] = [x - x0, y - y0];
    for (let j = Math.max(0, Math.floor(cy - reach)); j <= Math.min(h - 1, cy + reach); j++)
      for (let i = Math.max(0, Math.floor(cx - reach)); i <= Math.min(w - 1, cx + reach); i++) {
        const d = Math.hypot(i - cx, j - cy);
        if (d >= reach) continue;
        // Falls off like real light, but comes to an end.
        const v = (strength * (1 - (d / reach) ** 2)) / (1 + (d / core) ** 2);
        const k = (j * w + i) * 2 + channel;
        // Two lights add up softly and never burn out.
        data[k] = 255 - (255 - data[k]) * (1 - v);
      }
  };
  const p = new THREE.Vector3();
  for (const m of lanternsOf(decor, terrain)) {
    p.copy(BULB).applyMatrix4(m);
    shine(p.x, -p.z, 3.6, 15, 0.95, 0);
  }
  const house = houseAt(world, terrain);
  if (house)
    for (const { x, y, z, turn } of CLUBHOUSE_PANES) {
      p.set(x + Math.sin(turn) * 2.2, y, z + Math.cos(turn) * 2.2).applyMatrix4(house);
      shine(p.x, -p.z, 2.4, 9, 0.6, 0);
    }
  const [tee] = world.hole.line;
  shine(tee[0], tee[1], 9, 26, 0.85, 1);
  const { green } = world;
  const wide = Math.max(green.box[2] - green.box[0], green.box[3] - green.box[1]) / 2;
  shine(green.cx, green.cy, wide + 3, wide + 17, 0.95, 1);
  const map = new THREE.DataTexture(data, w, h, THREE.RGFormat);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.unpackAlignment = 1;
  map.needsUpdate = true;
  return map;
}

/** Bulbs of the lanterns and lit windows of the clubhouse, a touch larger than the glass they cover. */
export function bulbs(world: HoleWorld, terrain: Terrain, decor: Decor): THREE.BufferGeometry | null {
  const bulb = turned([[0, -0.31], [0.105, -0.3], [0.132, -0.24], [0.132, -0.03], [0, -0.028]], 14).translate(0.62, 2.24, 0);
  const plain = (g: THREE.BufferGeometry) => {
    const out = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(out.attributes)) if (name !== "position") out.deleteAttribute(name);
    return out;
  };
  const pieces = lanternsOf(decor, terrain).map((m) => plain(bulb.clone()).applyMatrix4(m));
  const house = houseAt(world, terrain);
  if (house)
    for (const { x, y, z, w, h, turn } of CLUBHOUSE_PANES)
      for (const side of [-1, 1]) {
        const half = plain(chunk(w / 2 - 0.06, h, 0.12, 0.03).translate((side * (w + 0.1)) / 4, 0, 0.082)).rotateY(turn).translate(x, y, z);
        pieces.push(half.applyMatrix4(house));
      }
  return pieces.length ? mergeGeometries(pieces) : null;
}

/** The glass of all lanterns in one piece. */
export function lanternGlass(decor: Decor, terrain: Terrain): THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial> | null {
  const places = lanternsOf(decor, terrain);
  if (!places.length) return null;
  const pane = build([{
    geo: turned([[0.1, -0.29], [0.125, -0.24], [0.125, -0.035]], 18), color: "#fff0c0", finish: "glass", at: [0.62, 2.24, 0],
    lay: ([x, y, z]) => [Math.abs(Math.atan2(x, z)) * 0.42, y * 3 + 0.45],
  }]);
  const mesh = new THREE.Mesh(mergeGeometries(places.map((m) => pane.clone().applyMatrix4(m)))!, forGood("lantern glass", () => Object.assign(brightMaterial(0.3, false, ["glass"]), { transparent: true, opacity: 0.42, depthWrite: false })));
  mesh.name = "lantern-glass";
  mesh.renderOrder = 3;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** Places of the halos: x, height, −y and size of each. The last two belong to the cart, it moves them itself. */
export const CART_LAMPS = 2;
export function haloSpots(decor: Decor, terrain: Terrain): Float32Array {
  const spots = lanternsOf(decor, terrain).map((m) => [...new THREE.Vector3().copy(BULB).applyMatrix4(m).toArray(), 2.6]);
  return Float32Array.from([...spots.flat(), ...new Array(CART_LAMPS * 4).fill(0)]);
}

const haloMaterial = () =>
  new THREE.ShaderMaterial({
    uniforms: { uLamps: shared.uLamps, uMist: { value: 0 } },
    vertexShader: `attribute vec4 spot;
    uniform float uMist;
    varying vec2 vAt;
    void main() {
      vAt = position.xy;
      vec4 mid = viewMatrix * vec4(spot.xyz, 1.0);
      // In front of the glass, or half of the halo would be inside of the lamp.
      mid.xyz *= 1.0 - 0.35 / max(1.0, length(mid.xyz));
      // From far away a halo is still a few pixels wide.
      float size = spot.w * (0.5 + 0.35 * uMist) + max(0.0, -mid.z - 30.0) * 0.006 * step(0.001, spot.w);
      gl_Position = projectionMatrix * vec4(mid.xy + position.xy * size, mid.z, 1.0);
    }`,
    fragmentShader: `uniform float uLamps, uMist;
    varying vec2 vAt;
    void main() {
      float r = 1.0 - min(1.0, length(vAt));
      gl_FragColor = vec4(vec3(1.0, 0.74, 0.36) * (r * r * r * 0.7 + r * r * (0.14 + 0.2 * uMist)) * uLamps, 1.0);
      #include <colorspace_fragment>
    }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });

/** Soft balls of light that always face the camera. */
export function halos(spots: Float32Array): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute("spot", new THREE.InstancedBufferAttribute(spots, 4).setUsage(THREE.DynamicDrawUsage));
  g.instanceCount = spots.length / 4;
  const m = forGood("halos", haloMaterial);
  const mesh = new THREE.Mesh(g, m);
  mesh.name = "halos";
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  mesh.onBeforeRender = () => void (m.uniforms.uMist.value = Math.max(sky.fog, sky.rain * 0.6, sky.snow * 0.6));
  return mesh;
}
