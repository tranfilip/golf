/**
 * Sends the next hole to the graphics chip while the one before is still being played. A piece at a time and only when the
 * browser has nothing else to do, so nobody notices. When the curtain falls, all of it is there already.
 */
import * as THREE from "three";
import { hush } from "@/lib/hush";
import { chip, forGood, takeOff } from "./chip";
import { thingsOf, type Parts } from "./groundwork";
import { pace } from "./pace";

/** A picture of a single pixel with nothing to be seen on it. Shapes are sent when they are drawn, there is no other way to do it. */
const desk = () =>
  forGood("desk", () => {
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }));
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { scene, mesh, camera: new THREE.Camera(), pixel: new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }) };
  });

function onDesk(gl: THREE.WebGLRenderer, work: (d: ReturnType<typeof desk>) => void): void {
  const d = desk();
  const before = gl.getRenderTarget();
  gl.setRenderTarget(d.pixel);
  try {
    work(d);
  } finally {
    gl.setRenderTarget(before);
  }
}
/** Has the shaders made that this takes, together with all others: one for shapes that know which way they face, one for shadows, which do not. */
export const layDesk = (gl: THREE.WebGLRenderer): void =>
  onDesk(gl, ({ scene, mesh, camera }) => {
    for (const names of [["position", "normal"], ["position"]]) {
      mesh.geometry = new THREE.BufferGeometry();
      for (const name of names) mesh.geometry.setAttribute(name, new THREE.Float32BufferAttribute([], 3));
      gl.compile(scene, camera);
    }
  });

function send(gl: THREE.WebGLRenderer, shape: THREE.BufferGeometry): void {
  const { start, count } = shape.drawRange;
  // All of its corners are sent for a single face. Without any, some chips would put off a part of the work until the hole is seen.
  shape.setDrawRange(0, 3);
  onDesk(gl, ({ scene, mesh, camera }) => {
    mesh.geometry = shape;
    gl.render(scene, camera);
  });
  shape.setDrawRange(start, count);
}

/** Longest wait for a quiet moment in milliseconds. A slow device never has one. */
const QUIET = { hurry: 30, calm: 400 };
/** Safari does not tell when it is idle. Right after a picture there is the most time until the next one. */
const quiet = (timeout: number) =>
  new Promise<void>((done) => {
    if (typeof requestIdleCallback === "function") requestIdleCallback(() => done(), { timeout });
    else if (document.hidden) setTimeout(done, timeout);
    else requestAnimationFrame(() => setTimeout(done));
  });
async function idle(timeout: number): Promise<void> {
  // Not while somebody watches a needle or a ball either, there every picture counts.
  do await quiet(timeout);
  while (hush.on || pace.hold);
}
/** Milliseconds of work and bytes in one go. In Safari the page is done with something long before the graphics chip is, so its own time tells too little. */
const SLICE = { time: 3, bytes: 2 ** 19 };
const bytesOf = (shape: THREE.BufferGeometry) => [...Object.values(shape.attributes), shape.index].reduce((n, data) => n + (data?.array.byteLength ?? 0), 0);
const bytesIn = ({ image }: THREE.Texture) => (image as { data?: ArrayBufferView } | null)?.data?.byteLength ?? 0;

/** The hole that waits for its turn. Until somebody draws it, nobody else would take it off the graphics chip again. */
let waiting: Parts | null = null;
/** The hole that is being drawn. */
let stage: Parts["models"] | null = null;

/** @param pace in a hurry when somebody is waiting for this hole already */
export async function sendAhead(parts: Parts, pace: keyof typeof QUIET = "calm"): Promise<void> {
  const gl = chip();
  if (!gl || waiting?.models === parts.models || stage === parts.models) return;
  forget();
  const mine = (waiting = parts);
  const gone = () => waiting !== mine || chip() !== gl || gl.getContext().isContextLost();
  await idle(QUIET[pace]);
  if (gone()) return;
  const { shapes, maps } = thingsOf(parts);
  const jobs = [
    ...maps.map((map) => ({ bytes: bytesIn(map), send: () => gl.initTexture(map) })),
    ...shapes.map((shape) => ({ bytes: bytesOf(shape), send: () => send(gl, shape) })),
  ];
  while (jobs.length) {
    await idle(QUIET[pace]);
    if (gone()) return;
    const from = performance.now();
    let sent = 0;
    do {
      const job = jobs.shift()!;
      sent += job.bytes;
      job.send();
    } while (jobs.length && sent + jobs[0].bytes <= SLICE.bytes && performance.now() - from < SLICE.time);
  }
}

/** This hole is on stage now and will be cleared away by those who draw it. Gives back what to do when it leaves. */
export function onStage(models: Parts["models"]): () => void {
  if (waiting?.models === models) waiting = null;
  stage = models;
  return () => void (stage === models && (stage = null));
}

function forget(): void {
  if (!waiting) return;
  const { shapes, maps } = thingsOf(waiting);
  for (const shape of shapes) takeOff(shape);
  for (const map of maps) map.dispose();
  waiting = null;
}
