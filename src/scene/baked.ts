/**
 * The shadows of everything that never moves, painted onto the land once and for all. Trees, houses and rocks throw them
 * into the shadow map, and to look them up there softly takes five samples for every pixel of the picture. As soon as the
 * sun stands still all of that is worked out once for the whole hole, seen from straight above, and the land gets by with
 * one sample. It is worked out by the very same lines of the shader, from the same map, and with twice as many points, so
 * the edges stay as soft and as dark as they were.
 */
import * as THREE from "three";
import { forGood } from "./chip";
import { isCovered } from "./quality";

/** Points of the painted shadows for each one of the shadow map, on both sides, and the most of them. */
const FINER = 2;
const MOST = 4096;
/** Points around the edge that are always in the light: whatever lies outside gets their colour. */
const RIM = 2;
/** All of it at once would be felt, so it is painted in so many strips, one in every picture or a few while nobody looks. */
const STRIPS = 8;
const UNSEEN = 2;
/** Slope towards the sun on which there still are as many points as promised. */
const SLOPE = 0.35;
/** Upwards share of the normal below which the land is so steep that from above there is too little of it to be seen. It goes on asking the shadow map. */
const STEEP = 0.72;

/** `uLaid` is 1 while there is something in the map. `uLaidAt` leads from a place on the ground to its point on it. */
const laid = { uLaid: { value: 0 }, uLaidMap: { value: null as THREE.Texture | null }, uLaidAt: { value: new THREE.Matrix3() } };
/** The light whose shadow map has changed since, and how much of it has been painted again. */
let due: THREE.DirectionalLight | null = null;
let strips = 0;

/** Whether there is still something to be painted. */
export const isLaying = (): boolean => !!due;

/** The shadow map gets drawn anew. Until the shadows have been painted again, everybody looks into the map itself. */
export function shadowsMoved(sun: THREE.DirectionalLight): void {
  laid.uLaid.value = 0;
  due = sun;
  strips = 0;
}

const ASKED = "getShadow( directionalShadowMap[ i ]";
/** Lets a material of the land make use of the painted shadows. `steep` is what tells its normal's share upwards in the shader. */
export function readsLaid(s: Parameters<THREE.Material["onBeforeCompile"]>[0], steep: string): void {
  Object.assign(s.uniforms, laid);
  s.vertexShader = s.vertexShader
    .replace("#include <common>", "#include <common>\nuniform mat3 uLaidAt;\nvarying vec2 vLaid;")
    .replace("#include <shadowmap_vertex>", "#include <shadowmap_vertex>\nvLaid = (uLaidAt * vec3(worldPosition.xz, 1.0)).xy;");
  s.fragmentShader = s.fragmentShader
    .replace("#include <common>", "#include <common>\nuniform float uLaid;\nuniform sampler2D uLaidMap;\nvarying vec2 vLaid;")
    .replace(
      "#include <shadowmap_pars_fragment>",
      `#include <shadowmap_pars_fragment>
      #if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF )
      float laidShadow(sampler2DShadow map, vec2 size, float strength, float bias, float radius, vec4 coord) {
        if (uLaid > 0.5 && ${steep} > ${STEEP.toFixed(2)}) return mix(1.0, texture2D(uLaidMap, vLaid).r, strength);
        return getShadow(map, size, strength, bias, radius, coord);
      }
      #endif`,
    )
    .replace("#include <lights_fragment_begin>", THREE.ShaderChunk.lights_fragment_begin.replace(ASKED, ASKED.replace("getShadow", "laidShadow")));
}

/** Looks at the land from above and writes down how much light gets there. */
const painter = () =>
  forGood("shadow painter", () => {
    const material = new THREE.ShaderMaterial({
      defines: { USE_SHADOWMAP: "", SHADOWMAP_TYPE_PCF: "" },
      uniforms: {
        uMap: { value: null as THREE.Texture | null }, uSize: { value: new THREE.Vector2() }, uSoft: { value: new THREE.Vector3() },
        uCast: { value: new THREE.Matrix4() }, uAt: { value: new THREE.Matrix3() },
      },
      vertexShader: `uniform mat4 uCast;
      uniform mat3 uAt;
      uniform vec3 uSoft;
      varying vec4 vCast;
      void main() {
        vec4 place = modelMatrix * vec4(position, 1.0);
        vCast = uCast * (place + vec4(normalize(mat3(modelMatrix) * normal) * uSoft.z, 0.0));
        gl_Position = vec4((uAt * vec3(place.xz, 1.0)).xy * 2.0 - 1.0, 0.0, 1.0);
      }`,
      fragmentShader: `#include <common>
      #include <packing>
      #include <shadowmap_pars_fragment>
      uniform sampler2DShadow uMap;
      uniform vec2 uSize;
      uniform vec3 uSoft;
      varying vec4 vCast;
      void main() { gl_FragColor = vec4(getShadow(uMap, uSize, 1.0, uSoft.x, uSoft.y, vCast)); }`,
      side: THREE.DoubleSide, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    mesh.name = "shadow-painter";
    mesh.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(mesh);
    return { material, mesh, scene, camera: new THREE.Camera(), target: null as THREE.WebGLRenderTarget | null };
  });

/** Has the shader of the painter made together with all others. For a map and not for the canvas: that would be another one, with the film in it, and the right one would only be made with the first strip. */
export function layPainter(gl: THREE.WebGLRenderer): void {
  const { mesh, scene, camera } = painter();
  const before = gl.getRenderTarget();
  gl.setRenderTarget(forGood("painter's pixel", (): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(1, 1, { format: THREE.RedFormat, depthBuffer: false })));
  mesh.geometry = new THREE.BufferGeometry();
  for (const name of ["position", "normal"]) mesh.geometry.setAttribute(name, new THREE.Float32BufferAttribute([], 3));
  gl.compile(scene, camera);
  gl.setRenderTarget(before);
}

const [CAST, PLACE] = [new THREE.Matrix4(), new THREE.Vector3()];

/** Lowest and highest place of the land that lies inside the shadow map. */
function rangeOf(land: THREE.BufferGeometry): [number, number] {
  const at = land.getAttribute("position");
  let [low, high] = [Infinity, -Infinity];
  for (let i = 0; i < at.count; i++) {
    const y = at.getY(i);
    if (y >= low && y <= high) continue;
    PLACE.fromBufferAttribute(at, i).applyMatrix4(CAST);
    // The corners of a large face may lie a little outside of it.
    if (PLACE.x < -0.2 || PLACE.x > 1.2 || PLACE.y < -0.2 || PLACE.y > 1.2) continue;
    low = Math.min(low, y);
    high = Math.max(high, y);
  }
  return low <= high ? [low, high] : [0, 0];
}

/** Works out the frame of the painted shadows and gets a map of the right size. */
function frame(gl: THREE.WebGLRenderer, shadow: THREE.DirectionalLightShadow, depth: THREE.Texture, land: THREE.BufferGeometry): void {
  const kit = painter();
  const { uniforms } = kit.material;
  const e = CAST.copy(shadow.matrix).elements;
  const [low, high] = rangeOf(land);
  // Across the light a place on the map does not depend on its height, along it the frame has to be longer.
  const mid = (low + high) / 2;
  const more = (Math.abs(e[5]) * (high - low)) / 2;
  const tall = 1 + 2 * more;
  // The lower the sun, the more of the shadow map goes to the slopes that face it.
  const lean = 1 + (SLOPE * Math.abs(e[5])) / Math.hypot(e[1], e[9]);
  const side = Math.min(MOST, gl.capabilities.maxTextureSize);
  const width = Math.min(side, Math.round(shadow.mapSize.x * FINER));
  const height = Math.min(side, Math.round(shadow.mapSize.y * FINER * tall * lean));
  // Leaves room for the rim.
  const [sx, sy] = [(width - 2 * RIM) / width, (height - 2 * RIM) / height / tall];
  uniforms.uAt.value.set(
    e[0] * sx, e[8] * sx, (e[12] + e[4] * mid) * sx + RIM / width,
    e[1] * sy, e[9] * sy, (e[13] + e[5] * mid + more) * sy + RIM / height,
    0, 0, 1,
  );
  uniforms.uCast.value.copy(CAST);
  uniforms.uMap.value = depth;
  uniforms.uSize.value.copy(shadow.mapSize);
  uniforms.uSoft.value.set(shadow.bias, shadow.radius, shadow.normalBias);
  if (kit.target && (kit.target.width !== width || kit.target.height !== height)) takeDown();
  kit.target ??= new THREE.WebGLRenderTarget(width, height, { format: THREE.RedFormat, depthBuffer: false, generateMipmaps: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
}

const CLEAR = new THREE.Color();
/** Paints one strip of the map. The first one makes all of it light before. */
function paint(gl: THREE.WebGLRenderer, shapes: readonly (THREE.BufferGeometry | null)[], strip: number): void {
  const { mesh, scene, camera, target } = painter();
  const { width, height } = target!;
  const before = gl.getRenderTarget();
  const { autoClear } = gl;
  gl.autoClear = false;
  if (!strip) {
    gl.getClearColor(CLEAR);
    const alpha = gl.getClearAlpha();
    target!.scissorTest = false;
    gl.setRenderTarget(target);
    gl.setClearColor(0xffffff, 1);
    gl.clear(true, false, false);
    gl.setClearColor(CLEAR, alpha);
  }
  // Nothing may be painted onto the rim.
  const [from, to] = [strip, strip + 1].map((n) => RIM + Math.round(((height - 2 * RIM) * n) / STRIPS));
  target!.scissor.set(RIM, from, width - 2 * RIM, to - from);
  target!.scissorTest = true;
  gl.setRenderTarget(target);
  for (const shape of shapes) {
    if (!shape) continue;
    mesh.geometry = shape;
    gl.render(scene, camera);
  }
  gl.setRenderTarget(before);
  gl.autoClear = autoClear;
}

/**
 * Paints the shadows if they have moved and the shadow map is ready, some of it in every picture.
 * @param land   the ground
 * @param bottom what lies below it in the ponds
 * @param still  false while the sun is on its way, then it is not worth it
 */
export function layShadows(gl: THREE.WebGLRenderer, land: THREE.BufferGeometry, bottom: THREE.BufferGeometry | null, still: boolean): void {
  const shadow = due?.shadow;
  if (!shadow || !still || gl.shadowMap.needsUpdate) return;
  const depth = shadow.map?.depthTexture;
  if (!depth) return;
  // One sample of the painted map is as good as one of the other.
  if (shadow.radius <= 0) return forgetLaid();
  if (!strips) frame(gl, shadow, depth, land);
  for (let n = isCovered() ? UNSEEN : 1; n > 0 && strips < STRIPS; n--) paint(gl, [bottom, land], strips++);
  if (strips < STRIPS) return;
  due = null;
  const { material, target } = painter();
  material.uniforms.uMap.value = null;
  laid.uLaidMap.value = target!.texture;
  laid.uLaidAt.value.copy(material.uniforms.uAt.value);
  laid.uLaid.value = 1;
}

/** Nobody needs the painted shadows any more. */
export function forgetLaid(): void {
  due = null;
  takeDown();
}
function takeDown(): void {
  const kit = painter();
  kit.target?.dispose();
  kit.target = null;
  laid.uLaid.value = 0;
  laid.uLaidMap.value = null;
}
