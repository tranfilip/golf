"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { Decor } from "@/game/decor";
import { signTurn } from "@/game/footprints";
import { long, type Vec2 } from "@/game/geom";
import { live, nowSeconds } from "@/game/live";
import { C } from "@/game/palette";
import { CUP_DEPTH, CUP_RADIUS, POLE_HEIGHT } from "@/game/physics";
import { CUP_CORNERS, type Terrain } from "@/game/terrain";
import { windVector } from "@/game/weather";
import type { HoleWorld } from "@/game/world";
import { newShadows } from "@/game/prepare";
import { forGood, takeOff } from "./chip";
import { fadesAway } from "./fading";
import { HOUSE, YARD } from "./finish";
import { CLOTH_HIGH, CLOTH_TOP, clothGeometry, clothIn, clothMaterial, FLAG_GROWS, flagWind, pinShadow } from "./flagcloth";
import { foamMaterial } from "./foam";
import { shapeOf } from "./groundwork";
import { at } from "./lamps";
import { modelOut, refill, type Model } from "./packed";
import { detail } from "./quality";
import { shadowsOf, type SceneModels } from "./scenemodels";
import { brightMaterial, build, turned } from "./shapes";
import { shadowMaterial, SUN } from "./shadow";
import { signFace } from "./signface";
import { shared, sky } from "./skylight";
import { drawsSlices } from "./slices";
import { breeze } from "./wind";

/** Rows of windows and a door, drawn on walls by the shader. A wall knows its own length and height, see furniture.ts. */
function houseMaterial(): THREE.MeshLambertMaterial {
  const mat = brightMaterial(0.12, true, ["plaster", "tiles"]);
  // Without a name of its own it would share the program of the plain material and lose its windows.
  mat.customProgramCacheKey = () => "house";
  const glow = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, gl) => {
    glow(s, gl);
    s.uniforms.uFoot = { value: new THREE.Color(C.stone[1]) };
    s.uniforms.uGlass = { value: new THREE.Color("#63b7c6") };
    s.uniforms.uFrame = { value: new THREE.Color(C.white) };
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 wall;\nvarying vec4 vWall;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWall = wall;");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uGlass;
        uniform vec3 uFrame;
        uniform vec3 uFoot;
        varying vec4 vWall;
        float shining;
        // Inside of a rectangle whose corners are round by r.
        float pane(vec2 p, vec2 half_, float r, float soft) {
          vec2 q = abs(p) - half_ + r;
          return 1.0 - smoothstep(-soft, soft, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r);
        }`,
      )
      .replace(
        "#include <alphamap_fragment>",
        `#include <alphamap_fragment>
        shining = 0.0;
        // The wall with the door is marked by a height of a hundred metres more.
        float high = mod(vWall.w, 100.0);
        if (vWall.z > 0.0) {
          // A plinth of stone in the shade of its own upper edge, and the shade of the eaves.
          float foot = 1.0 - smoothstep(-0.01, 0.01, vWall.y - 0.45);
          diffuseColor.rgb = mix(diffuseColor.rgb, uFoot * (0.86 + 0.3 * diffuseColor.g), foot);
          diffuseColor.rgb *= 1.0 - 0.2 * smoothstep(0.7, 0.0, high - vWall.y) - 0.12 * smoothstep(0.5, 0.0, vWall.y) + 0.12 * foot * smoothstep(0.36, 0.42, vWall.y);
        }
        if (vWall.z > 3.0) {
          float columns = max(1.0, floor((vWall.z - 0.8) / 3.1));
          float rows = max(1.0, floor((high - 0.4) / 3.0));
          vec2 pitch = vec2(vWall.z / columns, (high - 0.3) / rows);
          vec2 q = vWall.xy / pitch;
          vec2 p = (fract(q) - vec2(0.5, 0.54)) * pitch;
          vec2 pixel = fwidth(vWall.xy);
          float soft = max(0.01, max(pixel.x, pixel.y) * 0.6);
          float inside = step(0.0, vWall.y) * step(q.y, rows);
          float entry = step(100.0, vWall.w) * (1.0 - step(1.0, q.y)) * (1.0 - step(0.5, abs(floor(q.x) - floor(columns * 0.5))));
          if (entry * step(0.0, vWall.y) > 0.0) {
            vec2 e = vec2(p.x, vWall.y - 1.12);
            float leaf = pane(e, vec2(0.54, 1.04), 0.06, soft);
            float boards = 0.5 * lines(e.x * 4.6, 0.045, pixel.x * 4.6) + 0.35 * lines((e.y + 0.7) * 0.72, 0.02, pixel.y * 0.72);
            vec3 wood = vec3(0.36, 0.15, 0.058) * (1.0 - boards) * (1.0 + grained(vWall.xy * vec2(0.5, 0.12), pixel * vec2(0.5, 0.12)).a * 0.6);
            diffuseColor.rgb = mix(diffuseColor.rgb, uFrame, pane(e, vec2(0.68, 1.18), 0.1, soft));
            diffuseColor.rgb = mix(diffuseColor.rgb, wood, leaf);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.42, 0.05), pane(e - vec2(0.38, -0.08), vec2(0.045), 0.045, soft));
            float light = pane(e - vec2(0.0, 0.55), vec2(0.26, 0.2), 0.05, soft);
            diffuseColor.rgb = mix(diffuseColor.rgb, uGlass, light);
            shining = light * uLamps;
            inside = 0.0;
          }
          // The wall lies in shade around the frame and below the sill.
          diffuseColor.rgb *= 1.0 - 0.22 * inside * (pane(p + vec2(0.0, 0.09), vec2(0.86, 0.94), 0.26, 0.07 + soft));
          float frame = pane(p, vec2(0.74, 0.82), 0.2, soft);
          diffuseColor.rgb = mix(diffuseColor.rgb, uFrame, frame * inside);
          diffuseColor.rgb *= 1.0 - 0.24 * inside * frame * pane(p, vec2(0.635, 0.715), 0.17, soft + 0.012);
          diffuseColor.rgb = mix(diffuseColor.rgb, uFrame * (0.9 + 0.2 * step(-0.86, p.y)), pane(p + vec2(0.0, 0.88), vec2(0.88, 0.065), 0.03, soft) * inside);
          float glass = pane(p, vec2(0.6, 0.68), 0.14, soft) * (1.0 - pane(p, vec2(0.035, 1.0), 0.0, soft)) * (1.0 - pane(p - vec2(0.0, 0.24), vec2(1.0, 0.03), 0.0, soft));
          float gleam = p.x * 0.75 - p.y;
          gleam = smoothstep(-soft, soft, gleam + 0.12) * (1.0 - smoothstep(-soft, soft, gleam - 0.16)) + 0.6 * smoothstep(-soft, soft, gleam - 0.24) * (1.0 - smoothstep(-soft, soft, gleam - 0.32));
          diffuseColor.rgb = mix(diffuseColor.rgb, uGlass * (0.82 + 0.3 * smoothstep(-0.7, 0.7, p.y) + gleam * 0.34), glass * inside);
          gloss = max(gloss, 0.5 * glass * inside);
          // Somebody is at home behind every other window.
          float home = fract(sin(dot(floor(q) + floor(vWall.zw * 7.0), vec2(12.99, 78.23))) * 43758.55);
          shining = max(shining, glass * inside * step(0.45, home) * uLamps);
        }`,
      )
      .replace("#include <opaque_fragment>", "outgoingLight = mix(outgoingLight, vec3(1.0, 0.7, 0.32), shining);\n#include <opaque_fragment>");
  };
  return mat;
}

/** Small things further from the camera than this are not worth drawing, those under water even less. */
const REACH = { small: 190, deep: 110, foam: 260 };

const materials = () => {
  /** Metres to which they can be seen right now. */
  const far = { small: { value: REACH.small }, deep: { value: REACH.deep }, foam: { value: REACH.foam } };
  const plain = () => brightMaterial(0.08, true, YARD);
  return {
    far, mat: plain(), small: fadesAway(plain(), far.small), deep: fadesAway(plain(), far.deep), shadow: fadesAway(shadowMaterial(), far.small),
    bright: brightMaterial(0.2, true, HOUSE), hewn: brightMaterial(0.12, true, HOUSE), brick: houseMaterial(), froth: fadesAway(foamMaterial(), far.foam),
  };
};

/** Everything that stands around the hole and does not move, merged into a few draw calls. The models come from furniture.ts. */
export function Props({ world, terrain, decor, models }: { world: HoleWorld; terrain: Terrain; decor: Decor; models: SceneModels }) {
  const { far, ...mats } = forGood("props", materials);
  const objects = useMemo(() => {
    const { mat, small, deep, bright, hewn, brick, froth, shadow } = mats;
    const list: THREE.Mesh[] = [];
    /** Things that fade away when the camera is far from them. Those that are gone are not drawn at all. */
    const faint: { mesh: THREE.Mesh; reach: keyof typeof REACH }[] = [];
    const add = (geo: Model, m: THREE.Material, cast: boolean, reach?: keyof typeof REACH) => {
      const mesh = new THREE.Mesh(shapeOf(geo), m);
      mesh.name = m === shadow ? "things-shadow" : m === froth ? "foam" : m === deep ? "things-deep" : m === small ? "things-small" : "things";
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      drawsSlices(mesh, reach && far[reach]);
      list.push(mesh);
      if (reach) faint.push({ mesh, reach });
      return mesh;
    };
    for (const g of models.large) add(g, mat, true);
    for (const g of models.deep) add(g, deep, false, "deep");
    for (const g of models.small) add(g, small, false, "small");
    for (const g of models.foam) add(g, froth, false, "foam").receiveShadow = false;
    for (const g of models.bright) add(g, bright, false);
    for (const g of models.houses) add(g, brick, true);
    for (const g of models.marks) add(g, hewn, true);
    /** Shadows that lie on the ground for as long as the sun stays where it is. */
    const laid = models.laid.map((g) => {
      const mesh = add(g, shadow, false, "small");
      mesh.receiveShadow = false;
      mesh.renderOrder = 2;
      return mesh;
    });
    const face = decor.sign && signFace(world);
    if (face) {
      const { x, y, turn, s } = signTurn(decor.sign!);
      face.mesh.geometry.applyMatrix4(at(x, y, terrain.heightAt(x, y), turn, s));
      list.push(face.mesh);
    }
    return { list, face, faint, laid, sun: new THREE.Vector3(...models.sun), asked: false, gone: false, /** Shadows that are about to take their place. */ fresh: [] as Model[] };
    // The materials are the same for good.
  }, [world, terrain, decor, models]);

  useEffect(
    () => () => {
      objects.gone = true;
      objects.face?.dispose();
      for (const o of objects.list) takeOff(o.geometry);
    },
    [objects],
  );
  useFrame(({ camera }) => {
    // The sun has moved: new shadows are laid in the background and take the place of the old ones.
    if (!objects.asked && sky.still && objects.sun.distanceToSquared(SUN) > 1e-5) {
      objects.asked = true;
      objects.sun.copy(SUN);
      const sun = SUN.toArray();
      void newShadows(world, sun).then((fresh) => {
        objects.asked = false;
        if (!objects.gone) objects.fresh = fresh ?? shadowsOf(models.small, world, terrain, sun);
      });
    }
    // One in each picture, and into the memory of the old ones.
    const next = objects.fresh.pop();
    if (next) {
      const old = objects.laid[objects.fresh.length];
      if (!refill(old.geometry, next)) {
        old.geometry.dispose();
        old.geometry = modelOut(next);
      }
      // Whoever comes back to this hole finds them the way they are now, or has all of them laid again if some are missing.
      models.sun = objects.fresh.length ? [] : objects.sun.toArray();
    }
    const { small } = detail();
    far.small.value = REACH.small * small;
    far.deep.value = REACH.deep * small;
    for (const { mesh, reach } of objects.faint) {
      const { center, radius } = mesh.geometry.boundingSphere!;
      mesh.visible = center.distanceToSquared(camera.position) < (far[reach].value + radius) ** 2;
    }
  });

  return (
    <group>
      {objects.list.map((o) => (
        <primitive key={o.uuid} object={o} />
      ))}
    </group>
  );
}

const BRIGHT = new THREE.Color(1, 1, 1);
/** Plain colour that gets darker with the light, although no light ever falls on it. */
const flatColor = (color: string, rest: THREE.MeshBasicMaterialParameters) => {
  const m = new THREE.MeshBasicMaterial({ color, ...rest });
  m.userData.day = m.color.clone();
  return m;
};
/** Colour for every corner of a geometry, as a share of the colour of its material. */
const shaded = <T extends THREE.BufferGeometry>(g: T, f: (x: number, y: number, z: number) => number): T => {
  const p = g.getAttribute("position");
  g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => new Array(3).fill(f(p.getX(i), p.getY(i), p.getZ(i)))).flat(), 3));
  return g;
};
/** Stripes of the pole that can be seen above the green, black at the bottom and white at the top. */
const STRIPES = 6;
/** The pole is drawn a touch thicker than it is, or it would be lost on a phone. */
const POLE_WIDE = 0.029;
/** So deep that even a short pole seen up close still reaches the bottom of the cup. */
const POLE_DEEP = 0.7;
const BLACK = "#1d2226";

/** The hardest hit moves the top of the pole this far, in metres, and after so many seconds it stands still again. */
const POLE_SWING = 0.003;
const POLE_CALM = 0.3;
/** The same for the free end of the cloth, which takes a little longer to settle. */
const CLOTH_SWING = 0.05;
const CLOTH_CALM = 0.6;
/** What is left of a knock after `age` seconds, from 1 down to nothing at `calm`. */
const fading = (age: number, calm: number) => Math.max(0, 1 - age / calm) ** 2;

/** Pin with a white cloth that blows in the wind of the hole and stirs a little when the ball hits the pole, and a cup that is really hollow. */
export function Flag({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const [x, y] = world.hole.pin;
  const h = terrain.heightAt(x, y);
  const cloth = useRef<THREE.Group>(null);
  const pole = useRef<THREE.Group>(null);
  const kit = useMemo(() => {
    const stripe = POLE_HEIGHT / STRIPES;
    const plastic = { finish: "plastic" as const };
    const bands = Array.from({ length: STRIPES }, (_, i) => {
      const [low, high] = [i ? i * stripe : -POLE_DEEP, (i + 1) * stripe];
      return {
        geo: new THREE.CylinderGeometry(POLE_WIDE, POLE_WIDE, high - low, 14, 1, true), color: i % 2 ? C.white : BLACK,
        at: [0, (low + high) / 2, 0] as [number, number, number], ...plastic,
      };
    });
    const cap = { geo: new THREE.SphereGeometry(POLE_WIDE, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2), color: C.white, at: [0, POLE_HEIGHT, 0] as [number, number, number], ...plastic };
    // The cloth is sewn into a sleeve that is pulled over the pole, open at both ends.
    const sleeve = turned([[POLE_WIDE, -0.012], [0.041, 0], [0.043, 0.02], [0.043, CLOTH_HIGH - 0.02], [0.041, CLOTH_HIGH], [POLE_WIDE, CLOTH_HIGH + 0.012]], 14);
    const wall = (top: number, deep: number, rings = 1) =>
      new THREE.CylinderGeometry(CUP_RADIUS, CUP_RADIUS, deep, CUP_CORNERS, rings, true).translate(0, top - deep / 2, 0);
    return {
      pole: build([...bands, cap, { geo: sleeve, color: C.white, at: [0, CLOTH_TOP - CLOTH_HIGH, 0], ...plastic }]),
      mat: Object.assign(brightMaterial(0.1, false, ["plastic"]), { fog: false }),
      cloth: clothGeometry(),
      clothMat: clothMaterial(),
      // Many short pieces, so that its shadow follows the ground.
      stick: new THREE.CylinderGeometry(POLE_WIDE, POLE_WIDE, POLE_HEIGHT, 6, 56, true).translate(0, POLE_HEIGHT / 2, 0),
      shadow: pinShadow(),
      // Soil first, then the white liner with its grooves, as on a real green. The deeper, the darker.
      soil: shaded(wall(0.01, 0.05, 4), (_, y) => (y > -0.005 ? 1.25 : y > -0.02 ? 0.92 : 0.7)),
      liner: shaded(wall(-0.04, CUP_DEPTH - 0.04, 18), (_, y) => {
        const deep = (-0.04 - y) / (CUP_DEPTH - 0.04);
        const row = Math.round(deep * 18);
        return (1.08 - 0.5 * deep) * (row === 1 || row === 5 || row === 9 ? 0.72 : 1);
      }),
      floor: shaded(new THREE.CircleGeometry(CUP_RADIUS, CUP_CORNERS).rotateX(-Math.PI / 2).translate(0, -CUP_DEPTH, 0), (x, _, z) => 1.12 - 0.5 * (Math.hypot(x, z) / CUP_RADIUS)),
      soilMat: flatColor("#5d8a3a", { side: THREE.BackSide, vertexColors: true }),
      linerMat: new THREE.MeshLambertMaterial({ color: "#e9efea", vertexColors: true, side: THREE.BackSide, emissive: "#8fa39b", emissiveIntensity: 0.35 }),
      floorMat: flatColor("#5f7570", { vertexColors: true }),
      rim: new THREE.RingGeometry(CUP_RADIUS * 0.985, CUP_RADIUS * 1.1, CUP_CORNERS).rotateX(-Math.PI / 2),
      rimMat: flatColor(C.white, { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
      // From far away the hole would be a single pixel, a dark disc helps to find it.
      dot: new THREE.CircleGeometry(CUP_RADIUS, CUP_CORNERS).rotateX(-Math.PI / 2),
      dotMat: new THREE.MeshBasicMaterial({ color: C.ink, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    };
  }, []);
  /** These lie in the shade of the hole and get darker with the day. */
  const lit = useMemo(() => [kit.soilMat, kit.floorMat, kit.rimMat], [kit]);
  const dot = useRef<THREE.Mesh>(null);
  const inside = useRef<THREE.Group>(null);
  useEffect(() => () => Object.values(kit).forEach((k) => k.dispose()), [kit]);

  /** The wind as the cloth feels it. It follows the one of the hole softly when the weather turns. */
  const air = useRef({ world: null as HoleWorld | null, x: 0, y: 0, fall: 0, run: 0 }).current;
  useFrame((_, dt) => {
    if (!cloth.current || !pole.current) return;
    const step = Math.min(dt, 0.1);
    // The flag is lit a little better than the rest of the night.
    kit.clothMat.color.copy(sky.flat).lerp(BRIGHT, sky.lamps * 0.42);
    for (const m of lit) m.color.copy(m.userData.day).multiply(sky.flat);
    kit.shadow.update(terrain, x, y, h);

    const t = breeze.value;
    const age = nowSeconds() - live.knock.at;
    const fresh = air.world !== world;
    const [wx, wy] = windVector(world.wind, WIND);
    const share = world.gust(h);
    const ease = fresh ? 1 : 1 - Math.exp(-1.2 * step);
    air.x += (wx * share - air.x) * ease;
    air.y += (wy * share - air.y) * ease;
    // Gusts come and go together with those in the trees.
    const speed = long(air.x, air.y) * (1 + 0.2 * Math.sin(t * 0.37 + x * 0.013 - y * 0.021) + 0.07 * Math.sin(t * 1.3));
    const { fall, flap, pace } = clothIn(speed, shared.uWet.value, CLOTH);
    air.world = world;
    air.fall += (fall - air.fall) * (fresh ? 1 : 1 - Math.exp(-2.5 * step));
    // All waves of the shader fit into this many turns, so the number never gets coarse.
    air.run = (air.run + pace * step) % (40 * Math.PI);
    flagWind.uBlow.value.set(air.fall, flap, air.run);
    // It takes a moment until the knock has climbed up to the cloth, so nothing jumps.
    flagWind.uShiver.value.set(live.knock.power * CLOTH_SWING * Math.min(1, age / 0.08) * fading(age, CLOTH_CALM), age * 34);
    // The cloth streams with the wind, in a calm it only swings lazily.
    cloth.current.rotation.y = Math.atan2(air.y, air.x) + Math.sin(t * 0.7) * (0.06 + 0.22 / (1 + speed));
    // Drawn larger from far away, the pole still swings no further.
    const swing = (Math.sin(age * 75) * live.knock.power * POLE_SWING * fading(age, POLE_CALM)) / (POLE_HEIGHT * pole.current.scale.x);
    pole.current.rotation.set(swing * 0.8, 0, swing * 0.6);
    // Seen from far away the flag grows, otherwise nobody would find it on a phone.
    const d = Math.hypot(live.camera.x - x, live.camera.y - y, live.camera.z - h);
    const { sim } = live;
    const size = d < 15 ? Math.max(0.5, d / 15) : Math.min(FLAG_GROWS, Math.max(1, d / 62));
    // Up close it is kept short, but never while a ball could seem to fly through the missing part.
    const now = pole.current.scale.x;
    pole.current.scale.setScalar(now + (Math.max(size, sim && !sim.rolling ? 1 : 0) - now) * (1 - Math.exp(-9 * Math.min(dt, 0.1))));
    // The disc covers the hole, so nobody misses its walls.
    if (dot.current) dot.current.visible = d > 26;
    if (inside.current) inside.current.visible = d <= 26;
  });

  return (
    <group position={[x, h, -y]}>
      <mesh name="cup" geometry={kit.rim} material={kit.rimMat} position-y={0.014} />
      <group ref={inside}>
        <mesh name="cup" geometry={kit.soil} material={kit.soilMat} />
        <mesh name="cup" geometry={kit.liner} material={kit.linerMat} />
        <mesh name="cup" geometry={kit.floor} material={kit.floorMat} />
      </group>
      <mesh name="cup-far" ref={dot} geometry={kit.dot} material={kit.dotMat} position-y={0.026} />
      <group ref={pole}>
        <mesh name="flag" geometry={kit.pole} material={kit.mat} />
        <mesh name="flag-shadow" geometry={kit.stick} material={kit.shadow.pole} frustumCulled={false} renderOrder={2} />
        <group ref={cloth} position-y={CLOTH_TOP}>
          <mesh name="flag" geometry={kit.cloth} material={kit.clothMat} frustumCulled={false} />
          <mesh name="flag-shadow" geometry={kit.cloth} material={kit.shadow.cloth} frustumCulled={false} renderOrder={2} />
        </group>
      </group>
    </group>
  );
}
const WIND: Vec2 = [0, 0];
const CLOTH = { fall: 0, flap: 0, pace: 0 };
