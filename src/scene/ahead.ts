/**
 * Sends the next hole to the graphics chip while the result of the last one is being read. That is the only time when nobody
 * plays and nothing hurries, and even then it goes a small piece at a time and only when the browser has nothing else to do.
 * When the curtain falls, all of it is there already. Nothing of it is drawn before that, see warmup.ts.
 */
import * as THREE from "three";
import { nextFrame } from "@/game/frames";
import { live, nowSeconds } from "@/game/live";
import { useGame } from "@/game/store";
import { hush } from "@/lib/hush";
import { timed } from "@/lib/watcher";
import { chip, forGood, isShared, takeOff } from "./chip";
import { thingsOf, type Parts } from "./groundwork";

/** A picture of a single pixel with nothing to be seen on it. Shapes are sent when it is their turn to be drawn, there is no other way to do it. */
const desk = () =>
  forGood("desk", () => {
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }));
    mesh.name = "desk";
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { scene, mesh, camera: new THREE.Camera(), pixel: new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }) };
  });

function onDesk(gl: THREE.WebGLRenderer, work: (d: ReturnType<typeof desk>) => void): void {
  const d = desk();
  const before = gl.getRenderTarget();
  const { autoClear } = gl;
  // There is nothing to be cleared either, so the chip has nothing to paint at all.
  gl.autoClear = false;
  gl.setRenderTarget(d.pixel);
  try {
    work(d);
  } finally {
    gl.setRenderTarget(before);
    gl.autoClear = autoClear;
  }
}
/** A single corner. */
const sample = () => forGood("desk sample", () => new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0], 3)));
/** Has the shader made that this takes, together with all others. */
export const layDesk = (gl: THREE.WebGLRenderer): void =>
  onDesk(gl, ({ scene, mesh, camera }) => {
    mesh.geometry = sample();
    gl.compile(scene, camera);
  });
/** Uses it once as soon as it is there, so that nothing of that is left for later. */
export const tryDesk = (gl: THREE.WebGLRenderer): void => {
  const shape = sample();
  send(gl, shape, shape.getAttribute("position") as THREE.BufferAttribute);
};

const NOWHERE = new THREE.Sphere(new THREE.Vector3(), 1);
/**
 * Sends one piece of the data of a shape. The shape seems to consist of nothing else meanwhile and has nothing to be drawn,
 * so the chip has to take the data and nothing more: no way of drawing that it does not know yet, and no picture.
 */
function send(gl: THREE.WebGLRenderer, shape: THREE.BufferGeometry, data: THREE.BufferAttribute): void {
  const { attributes, index, boundingSphere, drawRange: { start, count } } = shape;
  shape.attributes = data === index ? {} : { cargo: data };
  shape.index = data === index ? index : null;
  // Otherwise the renderer would want to know how large it is, and it has no corners now.
  shape.boundingSphere ??= NOWHERE;
  shape.setDrawRange(0, 0);
  try {
    onDesk(gl, ({ scene, mesh, camera }) => {
      mesh.geometry = shape;
      gl.render(scene, camera);
      mesh.geometry = sample();
    });
  } finally {
    Object.assign(shape, { attributes, index, boundingSphere });
    shape.setDrawRange(start, count);
  }
}

/** Longest wait for a quiet moment in milliseconds. A slow device never has one. */
const QUIET = { hurry: 30, calm: 400 };
/** Seconds after the panel with the result has come until everybody around it has found their place. */
const SETTLED = 2;
/** Whether nobody plays and nothing hurries: behind the curtain, and while the player reads the result of the hole. While he aims he looks closely, and a ball, a ride or a camera on its way would be seen to stumble. */
function resting(): boolean {
  const { phase, curtain } = useGame.getState();
  return curtain || phase === "loading" || phase === "done" || (phase === "holed" && nowSeconds() - live.since > SETTLED);
}
/** Safari does not tell when it is idle. Right after a picture there is the most time until the next one. */
const quiet = (timeout: number) =>
  new Promise<void>((done) => {
    if (typeof requestIdleCallback === "function") requestIdleCallback(() => done(), { timeout });
    else if (document.hidden) setTimeout(done, timeout);
    else nextFrame(() => setTimeout(done));
  });
async function idle(how: keyof typeof QUIET): Promise<void> {
  do await quiet(QUIET[how]);
  while (hush.on || (how === "calm" && !resting()));
}
/** Waits until nobody plays and nothing hurries. */
export const calm = () => idle("calm");
/** Milliseconds of work and bytes in one go. In Safari the page is done with something long before the graphics chip is, so its own time tells too little. */
const SLICE = { time: 3, bytes: 2 ** 18 };
const bytesIn = ({ image }: THREE.Texture) => (image as { data?: ArrayBufferView } | null)?.data?.byteLength ?? 0;

/** The hole that waits for its turn, and what of it is on the graphics chip. Until somebody draws it, nobody else would take it off again. */
let waiting: { parts: Parts; there: Set<THREE.Texture | THREE.BufferGeometry> } | null = null;
/** The hole that is being drawn. */
let stage: Parts["models"] | null = null;

type Job = { bytes: number; send(): void };
/** Everything there is to be sent, piece by piece. */
function* jobsOf(gl: THREE.WebGLRenderer, parts: Parts, there: Set<THREE.Texture | THREE.BufferGeometry>): Generator<Job> {
  for (const thing of thingsOf(parts)) {
    there.add(thing);
    if (thing instanceof THREE.Texture) {
      yield { bytes: bytesIn(thing), send: () => gl.initTexture(thing) };
      continue;
    }
    // A course without water has a pond without corners.
    if (!thing.getAttribute("position")?.count) continue;
    for (const data of [...Object.values(thing.attributes), thing.index] as (THREE.BufferAttribute | null)[])
      if (data?.array.length && !isShared(data)) yield { bytes: data.array.byteLength, send: () => send(gl, thing, data) };
  }
}

/** @param how in a hurry when somebody is waiting for this hole already */
export async function sendAhead(parts: Parts, how: keyof typeof QUIET = "calm"): Promise<void> {
  const gl = chip();
  if (!gl || waiting?.parts.models === parts.models || stage === parts.models) return;
  forget();
  const mine = (waiting = { parts, there: new Set() });
  const gone = () => waiting !== mine || chip() !== gl || gl.getContext().isContextLost();
  await idle(how);
  if (gone()) return;
  const jobs = jobsOf(gl, parts, mine.there);
  let next = null as IteratorResult<Job, void> | null;
  const isOver = () => !!next?.done;
  while (!isOver()) {
    await idle(how);
    if (gone()) return;
    timed("ahead", () => {
      const from = performance.now();
      const isLate = () => performance.now() - from >= SLICE.time;
      let sent = 0;
      // To get the next piece ready is work as well, so sending it may have to wait for its own turn.
      for (next ??= jobs.next(); !next.done && !isLate() && (!sent || sent + next.value.bytes <= SLICE.bytes); next = jobs.next()) {
        sent += next.value.bytes;
        next.value.send();
      }
    });
  }
}

/** This hole is on stage now and will be cleared away by those who draw it. Gives back what to do when it leaves. */
export function onStage(models: Parts["models"]): () => void {
  if (waiting?.parts.models === models) waiting = null;
  stage = models;
  return () => void (stage === models && (stage = null));
}

function forget(): void {
  for (const thing of waiting?.there ?? []) {
    if (thing instanceof THREE.Texture) thing.dispose();
    else takeOff(thing);
  }
  waiting = null;
}
