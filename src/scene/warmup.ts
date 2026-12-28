/**
 * Gets a scene ready before anybody sees it: all shaders, all textures and all models are on the graphics chip, every
 * thing has been drawn once, and the level of detail is the one this device can keep up with. Nothing is added later.
 */
import type { RootState } from "@react-three/fiber";
import * as THREE from "three";
import { stir } from "@/game/loading";
import { live } from "@/game/live";
import type { OnStep } from "@/game/packing";
import type { HoleWorld } from "@/game/world";
import { tidyUp } from "@/lib/heap";
import { useSettings } from "@/lib/settings";
import type { Level } from "@/lib/storage";
import { layDesk, tryDesk } from "./ahead";
import { isLaying, layPainter } from "./baked";
import { awaitPicture } from "./chip";
import { pace } from "./pace";
import { WEATHER } from "./parts";
import { overviewPose } from "./pose";
import { bestAtFirst, budgetFor, climbs, fitting, levelNow, setBudget, sizeOf, useQuality } from "./quality";
import { keep, letGo } from "./resident";
import { eyeOf } from "./sight";
import { modelsOf, texturesOf } from "./things";
import { tourOf } from "./tour";
import { wayOf } from "./watch";

type Get = () => RootState;

const pause = () => new Promise<void>((done) => setTimeout(done));
/**
 * One of each kind of thing that throws a shadow: a thing of its own, and many copies of one. The shader of such a shadow is
 * made only when it falls into the shadow map, `compile` does not know it. A hole without a tree has none for the trees, and
 * the first one with trees would have to make it.
 */
function sampleCasters(): { casters: THREE.Mesh[]; dispose(): void } {
  // With normals, as every model here has them: without any it would be another shader.
  const corners = () => new THREE.Float32BufferAttribute(new Float32Array(9), 3);
  const shape = new THREE.BufferGeometry().setAttribute("position", corners()).setAttribute("normal", corners());
  const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const many = new THREE.InstancedMesh(shape, unseen, 1);
  const casters = [new THREE.Mesh(shape, unseen), many];
  for (const o of casters) Object.assign(o, { name: "caster", castShadow: true, frustumCulled: false });
  return { casters, dispose: () => [shape, unseen, many].forEach((it) => it.dispose()) };
}

/** Lets the page breathe whenever this much time has gone by, in milliseconds. */
const SLICE = 8;
function breather(): () => Promise<void> {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < SLICE) return;
    await pause();
    since = performance.now();
  };
}

/** Longest wait for shaders and pictures in milliseconds. Whatever is missing then has to come while the scene is there. */
const PATIENCE = { shaders: 30_000, picture: 5_000 };

type Program = { isReady(): boolean; getUniforms(): unknown; usedTimes: number };
/** Programs that stay when the materials of a hole are gone. The next hole needs the very same ones. */
const kept = new WeakSet<object>();
const programsOf = (gl: THREE.WebGLRenderer) => (gl.info.programs ?? []) as unknown as Program[];

/** Waits until all shaders are linked, without ever making the page wait. */
async function link(gl: THREE.WebGLRenderer, gone: () => boolean, onStep: OnStep): Promise<void> {
  const until = performance.now() + PATIENCE.shaders;
  while (!gone() && !gl.getContext().isContextLost() && performance.now() < until) {
    const all = programsOf(gl);
    const ready = all.filter((p) => p.isReady()).length;
    onStep((0.8 * ready) / Math.max(1, all.length));
    if (ready === all.length) break;
    await pause();
  }
  const breathe = breather();
  const linked = programsOf(gl);
  for (const [i, program] of linked.entries()) {
    if (gone()) return;
    // Asking for the inputs of a shader waits until it is linked. Better now than in the middle of a stroke.
    program.getUniforms();
    // One more user than there is: the shaders of a hole outlive its materials, the next hole needs the very same ones.
    if (!kept.has(program)) program.usedTimes++;
    kept.add(program);
    onStep(0.8 + (0.2 * (i + 1)) / linked.length);
    await breathe();
  }
}

/** Has all shaders made and all textures sent, also those of things that show up later, a few at a time and without waiting for the graphics chip. */
async function compile({ gl, scene, camera }: Stage, gone: () => boolean, onStep: OnStep = () => {}): Promise<void> {
  const known = new Set<string>();
  const first: THREE.Object3D[] = [];
  scene.traverse((o) => {
    const { material, instanceColor } = o as THREE.InstancedMesh;
    if (!material) return;
    const kind = `${(material as THREE.Material).uuid} ${o.type} ${o instanceof THREE.InstancedMesh} ${!!instanceColor} ${o.receiveShadow}`;
    if (!known.has(kind)) first.push(o);
    known.add(kind);
  });
  const breathe = breather();
  const textures = new Set<THREE.Texture>();
  layDesk(gl);
  layPainter(gl);
  for (const [i, o] of first.entries()) {
    if (gone()) return;
    gl.compile(o, camera, scene);
    texturesOf(gl, (o as THREE.Mesh).material as THREE.Material, textures);
    onStep((0.4 * (i + 1)) / first.length);
    await breathe();
  }
  for (const texture of textures) {
    if (gone()) return;
    gl.initTexture(texture);
    await breathe();
  }
  await link(gl, gone, (share) => onStep(0.4 + 0.6 * share));
}

type Stage = Pick<RootState, "gl" | "scene" | "camera">;
/** A layer for whatever is to be drawn alone. */
const ALONE = 31;
/**
 * Draws these things and nothing else, also when they are hidden, out of the picture or only wait for their moment.
 * @param arrange how much of each thing is drawn, everything as it is before that. Gives back what makes it as it was.
 */
function alone({ gl, scene, camera }: Stage, things: ReadonlySet<THREE.Object3D>, arrange: (o: THREE.Mesh) => () => void): void {
  const undo: (() => void)[] = [];
  scene.traverse((o) => {
    const { visible, frustumCulled } = o;
    const { mask } = o.layers;
    const isLight = (o as THREE.Light).isLight;
    undo.push(() => {
      Object.assign(o, { visible, frustumCulled });
      o.layers.mask = mask;
    });
    if (isLight || things.has(o)) o.layers.enable(ALONE);
    else o.layers.disable(ALONE);
    if (isLight) return;
    Object.assign(o, { visible: true, frustumCulled: false });
    if ((o as THREE.Mesh).geometry && things.has(o)) undo.push(arrange(o as THREE.Mesh));
  });
  const { mask } = camera.layers;
  camera.layers.set(ALONE);
  try {
    gl.render(scene, camera);
  } finally {
    camera.layers.mask = mask;
    for (const back of undo.reverse()) back();
  }
}
/** Has so many faces of a thing drawn, and so many copies of it if there are any. */
function show(o: THREE.Mesh, start: number, count: number, copies: number): () => void {
  const { geometry } = o;
  const { drawRange } = geometry;
  const before = { ...drawRange };
  geometry.setDrawRange(start, count);
  const back = () => geometry.setDrawRange(before.start, before.count);
  if (o instanceof THREE.InstancedMesh && o.instanceMatrix.count > 0) {
    const { count } = o;
    o.count = copies;
    return () => (back(), void (o.count = count));
  }
  if (geometry instanceof THREE.InstancedBufferGeometry) {
    const { instanceCount } = geometry;
    geometry.instanceCount = copies;
    return () => (back(), void (geometry.instanceCount = instanceCount));
  }
  return back;
}
/** Draws a single face of these things into a single pixel. */
function touch(stage: Stage, things: ReadonlySet<THREE.Object3D>): void {
  const { gl } = stage;
  const [test, box] = [gl.getScissorTest(), gl.getScissor(new THREE.Vector4())];
  gl.setScissorTest(true);
  gl.setScissor(0, 0, 1, 1);
  try {
    alone(stage, things, (o) => show(o, o.geometry.drawRange.start, 3, 1));
  } finally {
    gl.setScissor(box);
    gl.setScissorTest(test);
  }
}
const drawn = (scene: THREE.Scene): THREE.Mesh[] => {
  const all: THREE.Mesh[] = [];
  scene.traverse((o) => void ((o as THREE.Mesh).material && all.push(o as THREE.Mesh)));
  return all;
};

/** Tells when the graphics chip has done all that it was told to until now. */
function mark(gl: THREE.WebGLRenderer): () => boolean {
  const c = gl.getContext() as WebGL2RenderingContext;
  const fence = c.fenceSync(c.SYNC_GPU_COMMANDS_COMPLETE, 0);
  c.flush();
  const until = performance.now() + PATIENCE.picture;
  return () => {
    if (fence && performance.now() < until && c.clientWaitSync(fence, 0, 0) === c.TIMEOUT_EXPIRED) return false;
    c.deleteSync(fence);
    return true;
  };
}
async function done(gl: THREE.WebGLRenderer, gone: () => boolean): Promise<void> {
  const ready = mark(gl);
  while (!gone() && !ready()) await pause();
}

/** Ways of drawing that the graphics chip has gone through already. */
const tried = new Set<string>();
/** Pictures that may be on their way to the graphics chip at the same time. */
const QUEUE = 3;

/**
 * Tries out one after the other all that has never been drawn, first what can be seen, last the weather.
 * @param time milliseconds for the weather, a chip that takes very long should not keep the player waiting for things that may never come up
 */
async function tryOut(get: Get, gone: () => boolean, time = Infinity): Promise<void> {
  let until = Infinity;
  const { gl, scene } = get();
  const seen = (o: THREE.Object3D | null): boolean => !o || (o.visible && seen(o.parent));
  const rank = (o: THREE.Object3D) => (seen(o) ? 0 : WEATHER.has(o.name) ? 2 : 1);
  const rain = new Set<THREE.Object3D>();
  let left = drawn(scene).map((o) => ({ o, rank: rank(o) })).sort((a, b) => a.rank - b.rank).map(({ o, rank }) => (rank === 2 && rain.add(o), o));
  const running: (() => boolean)[] = [];
  while (left.length && !gone() && performance.now() < until && !gl.getContext().isContextLost()) {
    if (running[0]?.()) running.shift();
    let next: { o: THREE.Mesh; way: string } | null = null;
    left = left.filter((o) => {
      const way = next ? null : wayOf(gl, o, o.material as THREE.Material);
      if (way && !tried.has(way)) next = { o, way };
      return !way || next?.o === o;
    });
    if (!next || running.length >= QUEUE) {
      await pause();
      continue;
    }
    const { o, way } = next as { o: THREE.Mesh; way: string };
    if (until === Infinity && rain.has(o)) until = performance.now() + time;
    touch(get(), new Set([o]));
    tried.add(way);
    running.push(mark(gl));
    stir();
  }
}

/** So many things are drawn in one go. */
const HANDFUL = 48;
/** Does something with a thing while it has another model. */
function dressed(o: THREE.Mesh, model: THREE.BufferGeometry, work: () => void): void {
  const { geometry } = o;
  o.geometry = model;
  work();
  o.geometry = geometry;
}
/**
 * Draws a single face of everything there is, also of what stands behind the camera, of trees that are far away for now and
 * of whatever only comes with a stroke. That is enough for the home page, where nobody plays.
 */
async function touchAll(get: Get, gone: () => boolean, all = drawn(get().scene)): Promise<void> {
  for (let i = 0; i < all.length && !gone(); i += HANDFUL) {
    touch(get(), new Set(all.slice(i, i + HANDFUL)));
    await done(get().gl, gone);
    stir();
  }
  for (const o of all) for (const model of modelsOf(o)) if (!gone()) dressed(o, model, () => touch(get(), new Set([o])));
}

/** Most faces in one picture of those things. */
const FACES = 400_000;
const facesOf = ({ index, attributes: { position } }: THREE.BufferGeometry) => Math.ceil((index?.count ?? position?.count ?? 0) / 3);
/** How many copies of a thing there is room for. */
function roomFor(o: THREE.Mesh): number {
  if (o instanceof THREE.InstancedMesh) return o.instanceMatrix.count;
  if (!(o.geometry instanceof THREE.InstancedBufferGeometry)) return 1;
  // Several shapes may share one list, then each of them knows how much of it is its own.
  if (o.geometry.userData.room) return o.geometry.userData.room;
  const each = Object.values(o.geometry.attributes).filter((data) => data instanceof THREE.InstancedBufferAttribute);
  return each.reduce((n, { count, meshPerAttribute }) => Math.min(n, count * meshPerAttribute), Infinity);
}
/** All that has been drawn from its first face to its last one, for each renderer. Golfer, cart and materials go from hole to hole. */
const complete = new WeakMap<THREE.WebGLRenderer, WeakSet<object>>();
/**
 * Draws everything there is once and from its first face to its last one, every model on every level of detail and as many
 * copies as there is room for, whether it can be seen from anywhere or not. Sending the data is not enough, nor is a single
 * face of it: a chip like that of an iPhone gets hold of the memory only when it reads it for the first time, and that must
 * not happen while a ball is in the air.
 * @param until when the time for it is up. Whatever is left then is only touched.
 */
async function showAll(get: Get, gone: () => boolean, world: HoleWorld, until: number): Promise<void> {
  const { gl, scene, camera, size } = get();
  if (!complete.has(gl)) complete.set(gl, new WeakSet());
  const there = complete.get(gl)!;
  /** Looks at all of the hole from above, so that as little as possible lies outside of the picture. */
  const eye = (camera as THREE.PerspectiveCamera).clone();
  eye.clearViewOffset();
  const pose = overviewPose(world, size.width / size.height);
  const { x, y, z } = eyeOf({ x: 0, y: 0, z: 0 }, pose);
  eye.position.set(x, z, -y);
  eye.lookAt(pose.x, pose.z, -pose.y);
  const all = drawn(scene).filter((o) => !there.has(o) || !there.has(o.geometry));
  const copiesOf = (o: THREE.Mesh) => Math.max(1, Math.min(roomFor(o), Math.floor(FACES / Math.max(1, facesOf(o.geometry)))));
  const draw = async (things: THREE.Mesh[]) => {
    alone({ gl, scene, camera: eye }, new Set(things), (o) => show(o, 0, Infinity, copiesOf(o)));
    for (const o of things) there.add(o).add(o.geometry);
    await done(gl, gone);
    stir();
  };
  const isOver = () => gone() || performance.now() > until;
  let at = 0;
  while (at < all.length && !isOver()) {
    const things: THREE.Mesh[] = [];
    for (let faces = 0; at < all.length && things.length < HANDFUL; at++) {
      faces += facesOf(all[at].geometry) * copiesOf(all[at]);
      if (things.length && faces > FACES) break;
      things.push(all[at]);
    }
    await draw(things);
  }
  if (at < all.length) await touchAll(get, gone, all.slice(at));
  for (const o of all)
    for (const model of modelsOf(o)) {
      if (gone()) return;
      dressed(o, model, () => alone({ gl, scene, camera: eye }, new Set([o]), (it) => show(it, 0, Infinity, copiesOf(it))));
    }
  await done(gl, gone);
}

/** Whether this visit has found its level already. */
let fitted = false;
/** Milliseconds for the measuring of one level. */
const TRIAL = 80;

/** Tries out levels of detail while nobody can see it, and puts the right one in its place. */
function scales(get: Get, gone: () => boolean) {
  const picture = () => {
    const { gl, clock, advance } = get();
    const from = performance.now();
    advance(clock.elapsedTime);
    awaitPicture(gl);
    return performance.now() - from;
  };
  const sized = (level: Level, scale = 1) => {
    const { size, setDpr } = get();
    const area = size.width * size.height;
    const { sharp, least } = sizeOf(level, area, window.devicePixelRatio);
    pace.stage(area * sharp * sharp, sharp, least);
    setDpr(sharp * scale);
  };
  const cost = async (level: Level) => {
    if (gone()) return 0;
    useQuality.getState().found(level, false);
    sized(level);
    // The first one gets the picture used to its new size. After that the quickest one counts, the others were disturbed.
    picture();
    let best = Infinity;
    const from = performance.now();
    for (let n = 0; n < 2 || (n < 8 && performance.now() - from < TRIAL); n++) best = Math.min(best, picture());
    stir();
    await pause();
    return best;
  };
  /** The size that goes with what is known about the device by now. */
  const settle = () => sized(levelNow(), pace.scale);
  const take = (level: Level) => {
    useQuality.getState().found(level, false);
    sized(level);
    pace.onBudget = (pixels) => setBudget(level, pixels);
    pace.reset(budgetFor(level));
    settle();
  };
  return { cost, take, settle };
}

/** Finds out behind the loading screen which level of detail is right, once for each visit. True when it has changed something. How many pixels are right only the real pictures can tell. */
async function fit(get: Get, gone: () => boolean): Promise<boolean> {
  if (fitted || useSettings.getState().quality !== "auto") return false;
  fitted = true;
  const { cost, take } = scales(get, gone);
  const level = await fitting(levelNow(), cost, bestAtFirst());
  if (gone()) return (fitted = false);
  take(level);
  return true;
}

/**
 * Behind the curtain: how fine the next hole is, see `PROOF` in quality.ts, and how many pixels it gets, see `between` in
 * pace.ts. It stays like that for all of the hole. True when something has changed.
 */
async function climb(get: Get, gone: () => boolean): Promise<boolean> {
  const { cost, take, settle } = scales(get, gone);
  const now = levelNow();
  const resized = pace.between();
  let tried = false;
  const next = await climbs(now, (level) => ((tried = true), cost(level)));
  if (gone()) return false;
  if (tried || next !== now) take(next);
  else if (resized) settle();
  return tried || next !== now || resized;
}

/** Makes the scene try out everything on a stand-in, see standin.ts, for as long as the real hole is not there yet. */
export async function rehearse(get: Get, gone: () => boolean): Promise<void> {
  // Shadows are drawn by shaders of their own.
  get().gl.shadowMap.needsUpdate = true;
  await Promise.all([compile(get(), gone), tryOut(get, gone)]);
}

/** Milliseconds for snow, fog and the like that have not been tried out in the rehearsal. */
const EXTRA = 2000;
/** Most pictures for the shadows on the land, see baked.ts. */
const LAYING = 10;
/** Milliseconds in which everything is drawn once and the camera flies over the hole, for the first hole and for all others. A slow device sees less of it. */
const TOUR = { first: 3500, next: 1500 };

/**
 * Does all of it. When it is over, the next picture is the first one that may be seen.
 * @param first false when one hole takes the place of another one. All shaders are there then, and usually the hole as well, see ahead.ts.
 * @param world the hole that is going to be played, null when it is only looked at
 */
export async function warmUp(get: Get, first: boolean, world: HoleWorld | null, gone: () => boolean, onStep: OnStep): Promise<void> {
  letGo();
  await compile(get(), gone, (share) => onStep(0.6 * share));
  if (gone()) return;
  tryDesk(get().gl);
  const picture = async () => {
    get().advance(get().clock.elapsedTime);
    await done(get().gl, gone);
    stir();
  };
  if (first) {
    onStep(0.6);
    await tryOut(get, gone, EXTRA);
  }
  if (!world) await touchAll(get, gone);
  if (gone()) return;
  // Everybody finds their place, and the shadows are drawn.
  const { scene, gl } = get();
  const samples = first ? sampleCasters() : null;
  if (samples) {
    scene.add(...samples.casters);
    gl.shadowMap.needsUpdate = true;
  }
  try {
    await picture();
  } finally {
    if (samples) scene.remove(...samples.casters);
    samples?.dispose();
  }
  if (gone()) return;
  if (first) {
    onStep(0.7);
    // Another level may bring up something new.
    if (await fit(get, gone)) await picture();
  } else if (await climb(get, gone)) await picture();
  if (world && !gone()) {
    const from = performance.now();
    const until = from + (first ? TOUR.first : TOUR.next);
    await showAll(get, gone, world, from + (until - from) * 0.7);
    if (first) onStep(0.85);
    const { width, height } = get().size;
    try {
      for (const stop of tourOf(world, live.cart, width / height)) {
        if (gone() || performance.now() > until) break;
        live.tour = stop;
        await picture();
      }
    } finally {
      live.tour = null;
    }
  }
  if (gone()) return;
  if (first) onStep(0.95);
  // The shadows are painted a strip at a time. That is work as well, and the first pictures should not have to do it.
  for (let n = 0; n < LAYING && isLaying() && !gone(); n++) await picture();
  if (gone()) return;
  // From now on nothing of it is let go, see resident.ts.
  keep(get().gl, get().scene);
  // Nobody plays yet, and nothing of what the loading has left behind is needed any more.
  await tidyUp(gone);
  if (gone()) return;
  // The camera is back where it belongs, and so is everybody who goes by it.
  await picture();
  if (first) onStep(1);
}
