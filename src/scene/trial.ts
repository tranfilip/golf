/**
 * Switches that leave out one part of the picture after the other, to see what it costs on this very device. Only the
 * hidden panel turns them, see ui/PerfPanel.tsx. In a normal game all of it is there and nobody asks.
 */
import * as THREE from "three";
import { PARTS, type Group } from "./parts";
import { bend } from "./quality";

export type Switch = "shadows" | "ground" | Group | "film" | "edges";
export const SWITCHES: Record<Switch, string> = {
  shadows: "stíny", ground: "detail země", grass: "stébla trávy", tall: "vysoká tráva", water: "voda", trees: "stromy",
  small: "drobné objekty", bits: "částice", film: "barevné ladění", edges: "vyhlazení hran",
};
/** Pixels of the picture for one pixel of the page that can be tried out. */
const DOTS = [1, 1.5, 2, 3];
export const dotsHere = (): number[] => DOTS.filter((dots) => dots <= (window.devicePixelRatio || 1) + 0.01);

export const trial = {
  /** Whatever is switched off right now. */
  off: new Set<Switch>(),
  /** Pixels for one of the page instead of those that the level has, null without a wish. */
  dots: null as number | null,
  /** Draws the picture once more, as it is right now. The scene on the page puts it here. */
  draw: null as (() => void) | null,
};

export function turn(what: Switch, on: boolean): void {
  if (on) trial.off.delete(what);
  else trial.off.add(what);
  if (what === "ground") bend(on ? null : { shells: 1, pattern: 0, mirror: 0 });
}

/** Whether a thing is not to be drawn. */
export function leftOut({ name }: THREE.Object3D): boolean {
  const { off } = trial;
  if (!off.size) return false;
  const group = PARTS[name]?.[1];
  return (!!group && off.has(group)) || (off.has("shadows") && name.endsWith("-shadow"));
}

/** Milliseconds for one measurement, and how many pictures there are in it. */
const PRICE = { time: 150, least: 4, most: 60 };
const pixel = new Uint8Array(4);
/**
 * Milliseconds that one picture costs: the game, the drawing and the graphics chip one after the other. The pictures of the
 * game itself cannot tell, a display with sixty of them a second shows no more however little work they are.
 */
export function priceNow(gl: THREE.WebGLRenderer): number {
  const { draw } = trial;
  if (!draw) return NaN;
  const c = gl.getContext();
  const one = () => {
    draw();
    // Whoever wants to know a colour has to wait for the picture.
    c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, pixel);
  };
  // The first two get the chip used to what has changed.
  one();
  one();
  const from = performance.now();
  let n = 0;
  do {
    one();
    n++;
  } while (n < PRICE.least || (n < PRICE.most && performance.now() - from < PRICE.time));
  return (performance.now() - from) / n;
}

/** A picture next to that of the canvas. The canvas always smooths its edges, this one does not. */
let plain: { target: THREE.WebGLRenderTarget; scene: THREE.Scene; camera: THREE.Camera } | null = null;
function plainOf(gl: THREE.WebGLRenderer): NonNullable<typeof plain> {
  const { width, height } = gl.domElement;
  if (plain?.target.width === width && plain.target.height === height) return plain;
  plain?.target.dispose();
  const target = new THREE.WebGLRenderTarget(width, height, { stencilBuffer: true, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  gl.initRenderTarget(target);
  // The very same shaders as for the canvas draw into it. The numbers they write are those of the screen already, so it was made without a word about that.
  Object.assign(target, { isXRRenderTarget: true });
  target.texture.colorSpace = THREE.SRGBColorSpace;
  if (plain) (plain.scene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.uniforms.map.value = target.texture;
  const copy = () => {
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: { map: { value: target.texture } }, depthTest: false, depthWrite: false, toneMapped: false,
        vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }",
        fragmentShader: "uniform sampler2D map; varying vec2 at; void main() { gl_FragColor = texture2D( map, at ); }",
      }),
    );
    face.frustumCulled = false;
    return new THREE.Scene().add(face);
  };
  return (plain = { target, scene: plain?.scene ?? copy(), camera: plain?.camera ?? new THREE.Camera() });
}

/** Draws a picture the way the switches want it. */
export function drawn(gl: THREE.WebGLRenderer, draw: () => void): void {
  const { off } = trial;
  const tone = off.has("film") ? THREE.NoToneMapping : THREE.CustomToneMapping;
  if (gl.toneMapping !== tone) gl.toneMapping = tone;
  if (!off.has("edges")) return draw();
  const { target, scene, camera } = plainOf(gl);
  gl.setRenderTarget(target);
  draw();
  gl.setRenderTarget(null);
  gl.render(scene, camera);
}
