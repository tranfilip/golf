/**
 * The graphics chip and all that stays on it. There is one renderer for the whole visit: the home page and every course
 * draw with the same one, so shaders, noise, trees and materials get there once and never again.
 */
import * as THREE from "three";
import { WEBKIT } from "@/lib/engine";
import { Negative } from "./negative";
import "./quiet";
import { watchDraws } from "./watch";

let made: THREE.WebGLRenderer | null = null;
/** Where Safari paints, see negative.ts. */
let negative: Negative | null = null;

/**
 * How the picture gets to the display. Without alpha the browser knows that nothing shines through and can hand the canvas
 * on as it is, instead of mixing it with the page for every picture. three.js always asks for alpha, whatever it is told, so
 * the context is made here. The picture is not kept either (that would be a copy each time), the smooth edges are needed for
 * the grass, whose blades fade by them, and the stencil for the shadows on the ground.
 */
const OPAQUE: WebGLContextAttributes = {
  alpha: false, antialias: true, depth: true, stencil: true, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: "high-performance",
};
/** The same canvas with nothing but its colours. Everything else is on the negative. */
const PLAIN: WebGLContextAttributes = { ...OPAQUE, antialias: false, depth: false, stencil: false };

function opaque(): THREE.WebGLRenderer {
  const canvas = document.createElement("canvas");
  const context = (canvas.getContext("webgl2", WEBKIT ? PLAIN : OPAQUE) as WebGL2RenderingContext | null) ?? undefined;
  negative = WEBKIT && context ? new Negative(context) : null;
  const gl = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: false, stencil: true, powerPreference: "high-performance" });
  if (!negative) return gl;
  const { render } = gl;
  const paper = negative;
  gl.render = (scene, camera) => {
    paper.fit();
    render.call(gl, scene, camera);
    if (!gl.getRenderTarget()) paper.print();
  };
  return gl;
}

/** What is not a part of a finished picture. */
let depths: number[] | null = null;
/**
 * Tells the graphics chip that a finished picture consists of nothing but its colours. How far away everything was, and what
 * has been marked for the shadows, would otherwise be written from the chip into the memory, four samples for each pixel.
 */
export function finish(gl: THREE.WebGLRenderer): void {
  // A picture for the panel is not finished yet, see trial.ts.
  if (gl.getRenderTarget()) return;
  const c = gl.getContext() as WebGL2RenderingContext;
  // A negative has forgotten all of it already. There is only the chip to be sent off to its work, see frames.ts.
  if (negative) return c.flush();
  c.invalidateFramebuffer(c.FRAMEBUFFER, (depths ??= [c.DEPTH, c.STENCIL]));
}

const pixel = new Uint8Array(4);
/** Waits until the graphics chip has painted the last picture: whoever wants to know a colour has to wait for it. */
export function awaitPicture(gl: THREE.WebGLRenderer): void {
  const c = gl.getContext();
  const ask = () => c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, pixel);
  if (negative) negative.onCanvas(ask);
  else ask();
}

/** The renderer, if there is one yet. */
export const chip = (): THREE.WebGLRenderer | null => made;

/** The renderer of the visit. A new one is made only for the first scene, or when the browser has taken the old one away. */
export function renderer(): THREE.WebGLRenderer {
  if (made && !made.getContext().isContextLost()) return made;
  made?.dispose();
  made = opaque();
  keepSize(made.domElement);
  watchDraws(made);
  // React Three Fiber throws the context away together with the scene. The next scene needs it.
  made.forceContextLoss = () => {};
  // Looking for mistakes in a shader means waiting for it.
  made.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
  return made;
}

/**
 * A canvas that gets a width or a height throws its picture away and all the memory for the next one, also when that is as
 * large as before. Each change of the size is told to it twice, which would cost a phone twice the time.
 */
function keepSize(canvas: HTMLCanvasElement): void {
  for (const side of ["width", "height"] as const) {
    const own = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, side)!;
    Object.defineProperty(canvas, side, {
      configurable: true,
      get: () => own.get!.call(canvas),
      set: (to: number) => void (Math.floor(to) !== own.get!.call(canvas) && own.set!.call(canvas, to)),
    });
  }
}

const things = new Map<string, unknown>();
/** Something that is the same on every hole of every course, above all materials. It is made once and never thrown away. */
export function forGood<T>(name: string, make: () => T): T {
  if (!things.has(name)) things.set(name, make());
  return things.get(name) as T;
}

/** Remembers what has been made of a thing for as long as the thing itself is there. */
export function madeOf<K extends object, R extends unknown[], T>(make: (from: K, ...rest: R) => T): (from: K, ...rest: R) => T {
  const known = new WeakMap<K, { it: T }>();
  return (from, ...rest) => {
    let there = known.get(from);
    if (!there) known.set(from, (there = { it: make(from, ...rest) }));
    return there.it;
  };
}

/** Data that several shapes have in common. It stays on the graphics chip when one of them goes. */
const common = new WeakSet<object>();
/** Lets a shape borrow the corners and faces of another one, to which it can add something of its own. */
export function borrow<T extends THREE.BufferGeometry>(shape: T, from: THREE.BufferGeometry): T {
  for (const [name, data] of Object.entries(from.attributes)) shape.setAttribute(name, data);
  shape.setIndex(from.index);
  for (const data of [...Object.values(from.attributes), from.index]) if (data) common.add(data);
  return shape;
}
/** Whether something else needs this data as well. */
export const isShared = (data: object): boolean => common.has(data);
/** Takes a shape off the graphics chip, but not what it has borrowed. It can be drawn again at any time. */
export function takeOff(shape: THREE.BufferGeometry): void {
  const { attributes, index } = shape;
  shape.attributes = Object.fromEntries(Object.entries(attributes).filter(([, data]) => !common.has(data)));
  if (index && common.has(index)) shape.index = null;
  shape.dispose();
  Object.assign(shape, { attributes, index });
}
