/**
 * Tells the hidden panel what the graphics chip gets to see for the first time: a thing whose data it has never worked with
 * or not for so long that it may have let go of it, see resident.ts, and a new way of drawing. A chip like that of an iPhone
 * finishes its work on a shader only when it is drawn, and does so once more for everything else that such a thing brings
 * with it. All of that has to be over before the scene is shown, see warmup.ts, and here it can be seen whether it was.
 */
import * as THREE from "three";
import { wantsPanel, type Fresh } from "@/lib/watcher";
import { PARTS } from "./parts";
import { isCovered } from "./quality";
import { isAnchor, isKept } from "./resident";
import { leftOut, trial } from "./trial";

type Program = { id: number; name: string; type: string; isReady(): boolean; getAttributes(): Record<string, unknown> };

/** Everything that some chips finish a shader for only when it is drawn for the first time. Null as long as the shader is not there. */
export function wayOf(gl: THREE.WebGLRenderer, { type, geometry }: THREE.Mesh, m: THREE.Material): string | null {
  const { currentProgram } = gl.properties.get(m) as { currentProgram?: Program };
  if (!currentProgram?.isReady()) return null;
  // Data that this shader does not read makes no difference.
  const read = currentProgram.getAttributes();
  const kinds = Object.entries(geometry.attributes).filter(([name]) => name in read).map(([name, a]) => {
    const { array, itemSize, normalized } = a as THREE.BufferAttribute;
    return `${name} ${array.constructor.name} ${itemSize} ${normalized} ${"meshPerAttribute" in a}`;
  });
  return [currentProgram.id, type, m.side, m.transparent, m.blending, m.depthWrite, m.depthTest, m.colorWrite, m.polygonOffset, m.stencilWrite, ...kinds.sort()].join();
}

const nothing = (): Fresh => ({ things: [], ways: [], came: [], shaders: [] });
/** What the last pictures have shown for the first time. */
let fresh = nothing();
/** The same for all pictures without anything new. It never gets anything, whoever keeps it would find it in there later on. */
const NONE = nothing();
/** Gives away the list and begins a new one. */
export function freshNow(): Fresh {
  if (!fresh.things.length && !fresh.ways.length && !fresh.came.length && !fresh.shaders.length) return NONE;
  const now = fresh;
  fresh = nothing();
  return now;
}

/** Shaders that have been made since the page was opened. Those that are gone count as well, their numbers go on and on. */
const madeOn = (gl: THREE.WebGLRenderer) => ((gl.info.programs ?? []) as unknown as Program[]).reduce((n, { id }) => Math.max(n, id + 1), 0);
/** How many there were the last time, and how many have come while somebody was looking. */
let [there, late] = [0, 0];
/** Counts the shaders. Asked with every picture and once more before the scene is shown, so whatever was made behind the loading screen or the curtain does not count as late. */
export function shadersNow(gl: THREE.WebGLRenderer): { late: number } {
  const now = madeOn(gl);
  // Whatever a drawing has asked for has been noted by its name already, see `noted`. This one was made without being drawn.
  if (!isCovered()) for (const { id, name, type } of gl.info.programs as unknown as Program[]) if (id >= there) isLate(name || type);
  there = now;
  return { late };
}
function isLate(name: string): void {
  late++;
  fresh.shaders.push(name);
}
/**
 * A drawing may just have made a shader. Then it is known who has asked for it, and whether it was the game at all: the
 * switches of the panel draw in ways that no game ever does, and those shaders say nothing about it.
 */
function noted({ name, type }: THREE.Object3D, m: THREE.Material, { id }: Program): void {
  if (id < there) return;
  there = id + 1;
  if (!isCovered() && !trial.off.size) isLate(`${PARTS[name]?.[0] ?? (name || type)} (${m.name || m.type})`);
}

/** Whether nothing at all is drawn although the thing is there. */
const isEmpty = ({ geometry, count }: THREE.Mesh & { count?: number }) =>
  geometry.drawRange.count <= 0 || count === 0 || (geometry as THREE.InstancedBufferGeometry).instanceCount === 0;

/** Milliseconds after which the chip may have let go of what nobody has drawn. */
const FORGETS = 1000;
/** When the data of a shape was drawn the last time. */
const used = new WeakMap<object, number>();
const seen = new WeakSet<object>();
const tell = (names: string[], name: string) => void (names.includes(name) || names.push(name));
const ways = new Set<string>();
/** How each thing was drawn the last time, so that only a change has to be looked at closely. */
const last = new WeakMap<object, { shape: object; program: unknown; state: number }>();
const stateOf = (m: THREE.Material) =>
  m.side + 4 * +m.transparent + 8 * +m.depthWrite + 16 * +m.depthTest + 32 * +m.colorWrite + 64 * +m.stencilWrite + 128 * +m.polygonOffset + 256 * m.blending;

function look(gl: THREE.WebGLRenderer, o: THREE.Mesh, m: THREE.Material): void {
  const { currentProgram: program } = gl.properties.get(m) as { currentProgram?: Program };
  const state = stateOf(m);
  const was = last.get(o);
  const name = PARTS[o.name]?.[0] ?? (o.name || m.name || m.type);
  const now = performance.now();
  if (!isCovered() && !isAnchor(o)) {
    if (!(now - used.get(o.geometry)! < FORGETS) && !isKept(o.geometry)) tell(fresh.things, name);
    else if (!seen.has(o)) tell(fresh.came, name);
    seen.add(o);
  }
  used.set(o.geometry, now);
  if (was && was.shape === o.geometry && was.program === program && was.state === state) return;
  last.set(o, { shape: o.geometry, program, state });
  const way = wayOf(gl, o, m);
  if (!way || ways.has(way)) return;
  ways.add(way);
  if (!isCovered()) tell(fresh.ways, name);
}

/** Watches everything a renderer draws, if there is a panel that wants to know. Without one it stays as it is. */
export function watchDraws(gl: THREE.WebGLRenderer): void {
  if (!wantsPanel()) return;
  const draw = gl.renderBufferDirect;
  gl.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
    if (leftOut(object)) return;
    const lit = object.receiveShadow;
    if (lit && trial.off.has("shadows")) object.receiveShadow = false;
    draw.call(gl, camera, scene, geometry, material, object, group);
    object.receiveShadow = lit;
    const { currentProgram } = gl.properties.get(material) as { currentProgram?: Program };
    if (currentProgram) noted(object, material, currentProgram);
    if ((object as THREE.Mesh).geometry && !isEmpty(object as THREE.Mesh)) look(gl, object as THREE.Mesh, material);
  };
}
