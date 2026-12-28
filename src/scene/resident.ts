/**
 * Keeps everything of a hole in the memory of the graphics chip, whether it is in the picture or not.
 *
 * It is not enough that all of it has been sent and drawn once behind the curtain, see warmup.ts. A chip like that of an
 * iPhone only holds on to the memory it is working with. What no picture has asked for in about a second may be let go, and
 * the first picture that needs it again has to wait until all of it is back: a bed of flowers that comes into view while the
 * ball flies, or the blades that the club cuts. That takes as long as several pictures, and it happens again and again.
 *
 * To draw everything in every picture would help, but on some holes there is more than twice as much of it as a phone can
 * draw. So there are anchors instead: tiny things that read a single corner from many lists at once and lie beside the
 * picture, so that nothing of them is ever painted. To the chip a list that one corner is read from is in use as a whole.
 * The anchors take turns, and after a few pictures each list and each texture has had its own.
 */
import * as THREE from "three";
import { scalesHere } from "@/lib/scales";
import { forGood } from "./chip";
import { levelNow } from "./quality";
import { modelsOf, texturesOf } from "./things";

/** All of it has been in use after so many pictures. */
export const ROUND = 8;
/** Lists of corners that can be read at once, as many as every device allows, and textures. */
const LISTS = 16;
const MAPS = 8;
/** Pictures until everything has found its place after a change. */
const SETTLED = 20;
/** Corners that an anchor reads: a single face. */
const FACE = 3;

type List = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
/** What is on the chip: a list may only be a part of it. */
const bufferOf = (list: List) => ("data" in list ? list.data : list);
/** Copies of a thing that share an entry, 0 for a list with an entry for each corner. */
const stepOf = (list: List): number => (bufferOf(list) as THREE.InstancedBufferAttribute).meshPerAttribute ?? 0;
/** The chip gets ready for each way of reading a list once. So an anchor only reads lists of one kind, and there are just a few ways. */
const kindOf = (list: List) => {
  const data = bufferOf(list);
  return [list.array.constructor.name, list.itemSize, list.normalized, "stride" in data ? data.stride : data.itemSize, stepOf(list)].join();
};
/** The place of a copy is made of four parts, one of them is enough. */
const partOf = (list: List): List => (list.itemSize === 16 ? new THREE.InterleavedBufferAttribute(list as unknown as THREE.InterleavedBuffer, 4, 0) : list);

const names = Array.from({ length: LISTS }, (_, i) => `list${i}`);
/** Reads everything and puts the result to where nobody looks. The chip cannot know that before it has read all of it. */
const OUTSIDE = "gl_Position = vec4(2.0 + abs(sin(dot(sum, vec4(1.0)))), 2.0, 2.0, 1.0);";
const NOTHING = "precision mediump float;\nout vec4 paint;\nvoid main() { paint = vec4(0.0); }";
const readsLists = () =>
  // Raw, or three.js would declare a few lists of its own and there would be too many of them.
  forGood("anchor of lists", () => new THREE.RawShaderMaterial({
    name: "anchor of lists", glslVersion: THREE.GLSL3,
    vertexShader: `${names.map((n) => `in vec4 ${n};`).join("\n")}
    void main() {
      vec4 sum = ${names.join(" + ")};
      ${OUTSIDE}
    }`,
    fragmentShader: NOTHING,
  }));
/** Each of them has its own textures, but all of them share a shader. */
const readsMaps = (maps: THREE.Texture[]) => new THREE.RawShaderMaterial({
  name: "anchor of textures", glslVersion: THREE.GLSL3,
  uniforms: { uMaps: { value: Array.from({ length: MAPS }, (_, i) => maps[Math.min(i, maps.length - 1)]) } },
  vertexShader: `precision highp sampler2D;
    in vec3 position;
    uniform sampler2D uMaps[${MAPS}];
    void main() {
      vec4 sum = vec4(position, 1.0);
      ${Array.from({ length: MAPS }, (_, i) => `sum += texture(uMaps[${i}], vec2(0.5));`).join("\n")}
      ${OUTSIDE}
    }`,
  fragmentShader: NOTHING,
});
const face = () => forGood("anchor face", () => new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3)));

function anchor(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  // Or it would be measured, and there is nothing to measure.
  geometry.boundingSphere ??= new THREE.Sphere();
  geometry.setDrawRange(0, FACE);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "anchor";
  mesh.frustumCulled = mesh.matrixAutoUpdate = mesh.visible = false;
  // Together, and before everything else.
  mesh.renderOrder = -1000;
  return mesh;
}
export const isAnchor = (o: THREE.Object3D): boolean => o.name === "anchor";

/** So many lists of one kind, the last one again and again if there are not enough. */
export type Group = { lists: List[]; /** Corners that each of them has at least. */ corners: number };
/** Puts lists of the same kind together, the long ones first. */
export function grouped(lists: Iterable<List>): Group[] {
  const kinds = new Map<string, List[]>();
  for (const list of lists) {
    if (!stepOf(list) && list.count < FACE) continue;
    const kind = kindOf(list);
    if (!kinds.has(kind)) kinds.set(kind, []);
    kinds.get(kind)!.push(list);
  }
  return [...kinds.values()].flatMap((all) => {
    all.sort((a, b) => b.count - a.count);
    return Array.from({ length: Math.ceil(all.length / LISTS) }, (_, g): Group => {
      const mine = all.slice(g * LISTS, (g + 1) * LISTS);
      const corners = stepOf(mine[0]) ? Infinity : mine[mine.length - 1].count;
      return { lists: Array.from({ length: LISTS }, (_, i) => mine[Math.min(i, mine.length - 1)]), corners };
    });
  });
}
/** A list of faces and a group of lists of corners that is long enough for its first face. Each group and each list of faces is there at least once. */
export function paired(faces: readonly THREE.BufferAttribute[], groups: readonly Group[]): { faces: THREE.BufferAttribute | null; group: Group }[] {
  const left = new Set(groups);
  const out: { faces: THREE.BufferAttribute | null; group: Group }[] = [];
  for (const index of faces) {
    if (index.count < FACE) continue;
    const last = Math.max(index.getX(0), index.getX(1), index.getX(2));
    const fits = (g: Group) => g.corners > last;
    const group = [...left].find(fits) ?? groups.find(fits);
    if (!group) continue;
    left.delete(group);
    out.push({ faces: index, group });
  }
  return [...out, ...[...left].map((group) => ({ faces: null, group }))];
}

/** What is being kept right now. */
type Kept = {
  gl: THREE.WebGLRenderer; scene: THREE.Scene; group: THREE.Group; anchors: THREE.Mesh[];
  /** All shapes and textures whose data is kept. */
  shapes: Set<THREE.BufferGeometry>; plain: THREE.Texture[];
  /** Pictures since then, and at which of them all of it has to be looked up again. */
  at: number; again: number;
  level: string; bytes: number; lists: number; maps: number;
};
let kept: Kept | null = null;

/** Whether the data of a shape is in use all the time. */
export const isKept = (shape: THREE.BufferGeometry): boolean => !!kept?.shapes.has(shape);
/** What the hidden panel says about it. */
export const keptNow = (): { bytes: number; lists: number; maps: number } | null => kept && { bytes: kept.bytes, lists: kept.lists, maps: kept.maps };

/** Lets everything go. */
export function letGo(): void {
  if (!kept) return;
  const { group, scene, anchors, shapes, plain } = kept;
  kept = null;
  scene.remove(group);
  for (const thing of [...shapes, ...plain]) (thing as THREE.BufferGeometry).removeEventListener("dispose", thrownAway);
  for (const { geometry, material } of anchors) {
    if (geometry === face()) (material as THREE.Material).dispose();
    else {
      // The lists belong to somebody else.
      geometry.attributes = {};
      geometry.index = null;
      geometry.dispose();
    }
  }
}

/**
 * Somebody throws away a shape or a texture. An anchor that reads it once more would send it to the chip again, where it
 * would stay for good. So all of them go at once, and new ones come when everything has found its place.
 */
function thrownAway(): void {
  if (!kept) return;
  const { gl, scene, level } = kept;
  letGo();
  kept = { gl, scene, group: new THREE.Group(), anchors: [], shapes: new Set(), plain: [], level, at: 0, again: SETTLED, bytes: 0, lists: 0, maps: 0 };
}

/** Two anchors that are there from the start, so that their shaders are made together with all others. */
export function sampleAnchors(): THREE.Mesh[] {
  const map = forGood("anchor map", () => {
    const t = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    t.needsUpdate = true;
    return t;
  });
  const lists = forGood("anchor sample", () => {
    const g = new THREE.BufferGeometry();
    for (const name of names) g.setAttribute(name, face().getAttribute("position"));
    return g;
  });
  return [anchor(lists, readsLists()), anchor(face(), forGood("anchor of textures", () => readsMaps([map])))];
}

/** Whether a texture is read the plain way, as all of them are. */
const isPlain = (t: THREE.Texture) => !["isDataArrayTexture", "isData3DTexture", "isCubeTexture", "isDepthTexture"].some((kind) => kind in t);
const bytesOf = ({ image }: THREE.Texture) => (image as { data?: ArrayBufferView } | null)?.data?.byteLength ?? 0;

/** From now on everything in the scene stays in use. To be called once all of it is there. */
export function keep(gl: THREE.WebGLRenderer, scene: THREE.Scene): void {
  letGo();
  const lists = new Map<object, List>();
  const faces = new Set<THREE.BufferAttribute>();
  const maps = new Set<THREE.Texture>();
  const shapes = new Set<THREE.BufferGeometry>();
  const add = (list: List | null | undefined) => {
    if (list?.array.length) lists.set(bufferOf(list), partOf(list));
  };
  scene.traverse((o) => {
    const { geometry, material, instanceMatrix, instanceColor } = o as THREE.InstancedMesh;
    if (!geometry || !material || isAnchor(o)) return;
    for (const shape of [geometry, ...modelsOf(o as THREE.Mesh)]) {
      shapes.add(shape);
      for (const list of Object.values(shape.attributes)) add(list as List);
      if (shape.index?.array.length) faces.add(shape.index);
    }
    add(instanceMatrix);
    add(instanceColor);
    // The places of the bones are not among them: a few numbers that are sent anew with every picture, see Golfer.tsx.
    texturesOf(gl, material as THREE.Material, maps);
  });
  const anchors = paired([...faces], grouped(lists.values())).map(({ faces: index, group }) => {
    const g = new THREE.BufferGeometry();
    group.lists.forEach((list, i) => g.setAttribute(names[i], list));
    g.setIndex(index);
    return anchor(g, readsLists());
  });
  const plain = [...maps].filter(isPlain);
  for (let i = 0; i < plain.length; i += MAPS) anchors.push(anchor(face(), readsMaps(plain.slice(i, i + MAPS))));
  const group = new THREE.Group();
  group.matrixAutoUpdate = false;
  group.add(...anchors);
  scene.add(group);
  // What was made here has not been weighed yet.
  scalesHere()?.weigh([[...lists.values(), ...faces].map((list) => list.array), plain.map(({ image }) => (image as { data?: unknown } | null)?.data)]);
  const bytes = [...lists.values(), ...faces].reduce((n, { array }) => n + array.byteLength, 0) + plain.reduce((n, map) => n + bytesOf(map), 0);
  for (const thing of [...shapes, ...plain]) (thing as THREE.BufferGeometry).addEventListener("dispose", thrownAway);
  kept = { gl, scene, group, anchors, shapes, plain, level: levelNow(), at: 0, again: Infinity, bytes, lists: lists.size + faces.size, maps: plain.length };
}

/** To be called with every picture: the next few anchors have their turn. In the first one it is all of them, so nothing about them is new later on. */
export function takeTurns(): void {
  if (!kept) return;
  // Another level of detail brings other shapes. That never happens while everything is in time.
  if (kept.level !== levelNow()) {
    kept.level = levelNow();
    kept.again = kept.at + SETTLED;
  }
  if (kept.at >= kept.again) keep(kept.gl, kept.scene);
  const { anchors, at } = kept;
  for (let i = 0; i < anchors.length; i++) anchors[i].visible = !at || i % ROUND === at % ROUND;
  kept.at++;
}
