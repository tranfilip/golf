/**
 * Gets a scene ready before anybody sees it: all shaders, all textures and all models are on the graphics chip, every
 * thing has been drawn once, and the level of detail is the one this device can keep up with. Nothing is added later.
 */
import type { RootState } from "@react-three/fiber";
import * as THREE from "three";
import { stir } from "@/game/loading";
import type { OnStep } from "@/game/packing";
import { useSettings } from "@/lib/settings";
import type { Level } from "@/lib/storage";
import { layDesk, tryDesk } from "./ahead";
import { isLaying, layPainter } from "./baked";
import { pace } from "./pace";
import { WEATHER } from "./parts";
import { bestAtFirst, budgetFor, climbs, fitting, levelNow, setBudget, sizeOf, useQuality } from "./quality";
import { wayOf } from "./watch";

type Get = () => RootState;

const pause = () => new Promise<void>((done) => setTimeout(done));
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

/** All textures a material reads, also those that only its own shader knows. */
function texturesOf(gl: THREE.WebGLRenderer, material: THREE.Material, into: Set<THREE.Texture>): void {
  const { uniforms } = gl.properties.get(material) as { uniforms?: Record<string, THREE.IUniform> };
  for (const value of [...Object.values(material), ...Object.values(uniforms ?? {}).map((u) => u?.value)])
    if (value instanceof THREE.Texture && !(value as { isRenderTargetTexture?: boolean }).isRenderTargetTexture && value.image) into.add(value);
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
 * Draws a few faces of these things into a single pixel, also when they are hidden, out of the picture or only wait for
 * their moment.
 */
function touch({ gl, scene, camera }: Stage, things: ReadonlySet<THREE.Object3D>, faces: number): void {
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
    if (isLight) return;
    Object.assign(o, { visible: true, frustumCulled: false });
    const { geometry } = o as THREE.Mesh;
    if (!geometry || !things.has(o)) return;
    const { start, count } = geometry.drawRange;
    geometry.setDrawRange(start, faces * 3);
    undo.push(() => geometry.setDrawRange(start, count));
    if (o instanceof THREE.InstancedMesh && o.instanceMatrix.count > 0) {
      const { count } = o;
      o.count = 1;
      undo.push(() => void (o.count = count));
    } else if (geometry instanceof THREE.InstancedBufferGeometry) {
      const { instanceCount } = geometry;
      geometry.instanceCount = 1;
      undo.push(() => void (geometry.instanceCount = instanceCount));
    }
  });
  const { mask } = camera.layers;
  const [test, box] = [gl.getScissorTest(), gl.getScissor(new THREE.Vector4())];
  camera.layers.set(ALONE);
  gl.setScissorTest(true);
  gl.setScissor(0, 0, 1, 1);
  try {
    gl.render(scene, camera);
  } finally {
    camera.layers.mask = mask;
    gl.setScissor(box);
    gl.setScissorTest(test);
    for (const back of undo.reverse()) back();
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
    touch(get(), new Set([o]), 1);
    tried.add(way);
    running.push(mark(gl));
    stir();
  }
}

/** So many things are drawn in one go. */
const HANDFUL = 48;
/**
 * Draws a single face of everything there is, also of what stands behind the camera, of trees that are far away for now and
 * of whatever only comes with a stroke. Sending the data is not enough: a chip like that of an iPhone arranges it in its own
 * way when it draws a thing for the first time, and that must not happen while a ball is in the air.
 */
async function touchAll(get: Get, gone: () => boolean): Promise<void> {
  const all = drawn(get().scene);
  for (let i = 0; i < all.length && !gone(); i += HANDFUL) {
    touch(get(), new Set(all.slice(i, i + HANDFUL)), 1);
    await done(get().gl, gone);
    stir();
  }
  // Whoever changes his model on the way keeps all of them in `userData.models`.
  for (const o of all) {
    const { models } = o.userData as { models?: THREE.BufferGeometry[] };
    const { geometry } = o;
    for (const model of models ?? []) {
      if (model === geometry || gone()) continue;
      o.geometry = model;
      touch(get(), new Set([o]), 1);
      o.geometry = geometry;
    }
  }
}

/** Whether this visit has found its level already. */
let fitted = false;
/** Milliseconds for the measuring of one level. */
const TRIAL = 80;

/** Tries out levels of detail while nobody can see it, and puts the right one in its place. */
function scales(get: Get, gone: () => boolean) {
  const pixel = new Uint8Array(4);
  const picture = () => {
    const { gl, clock, advance } = get();
    const c = gl.getContext();
    const from = performance.now();
    advance(clock.elapsedTime);
    // Whoever wants to know a colour has to wait for the picture.
    c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, pixel);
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
  const take = (level: Level) => {
    useQuality.getState().found(level, false);
    sized(level);
    pace.onBudget = (pixels) => setBudget(level, pixels);
    pace.reset(budgetFor(level));
    sized(level, pace.scale);
  };
  return { cost, take };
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

/** Tries the finest level behind the curtain where the game has not begun with it, see `PROOF` in quality.ts. True when it has tried something. */
async function climb(get: Get, gone: () => boolean): Promise<boolean> {
  const { cost, take } = scales(get, gone);
  const now = levelNow();
  let tried = false;
  const up = await climbs(now, (level) => ((tried = true), cost(level)));
  if (tried && !gone()) take(up ? "high" : now);
  return tried;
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

/**
 * Does all of it. When it is over, the next picture is the first one that may be seen.
 * @param first false when one hole takes the place of another one. All shaders are there then, and usually the hole as well, see ahead.ts.
 */
export async function warmUp(get: Get, first: boolean, gone: () => boolean, onStep: OnStep): Promise<void> {
  await compile(get(), gone, (share) => onStep(0.6 * share));
  if (gone()) return;
  tryDesk(get().gl);
  const picture = async () => {
    get().advance(get().clock.elapsedTime);
    await done(get().gl, gone);
  };
  if (first) {
    onStep(0.7);
    await tryOut(get, gone, EXTRA);
  }
  await touchAll(get, gone);
  if (gone()) return;
  // Everybody finds their place, and the shadows are drawn.
  await picture();
  if (gone()) return;
  if (first) {
    onStep(0.9);
    // Another level may bring up something new.
    if (await fit(get, gone)) await picture();
  } else if (await climb(get, gone)) await picture();
  // The shadows are painted a strip at a time. That is work as well, and the first pictures should not have to do it.
  for (let n = 0; n < LAYING && isLaying() && !gone(); n++) await picture();
  if (first) onStep(1);
}
