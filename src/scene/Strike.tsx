"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { clamp, lerp, smoothstep } from "@/game/geom";
import { live, nowSeconds } from "@/game/live";
import { C } from "@/game/palette";
import { Surf } from "@/game/surface";
import type { Terrain } from "@/game/terrain";
import { windVector } from "@/game/weather";
import type { HoleWorld } from "@/game/world";
import { forGood } from "./chip";
import { blade, crumb, dent, DROPS, flyTo, GRAVEL, KEPT, landing, ROOM, sandOf, scar, SCRAPS, SNOW, SOIL, sprayOf, turfOf, turfRoots, turfTop, WET_SAND, type Blow, type Flight } from "./divot";
import { burst } from "./Effects";
import { detail } from "./quality";
import { brightMaterial, drawAlways, type XYZ } from "./shapes";
import { shared, sky } from "./skylight";

/** A blow, where it hits, which way it goes and the moment of the contact. That one lies between two pictures. */
type Hit = Omit<Blow, "wet"> & { x: number; y: number; yaw: number; at: number };
let hit: Hit | null = null;
/** The club has just met the ball. Whatever it throws up can be seen in this very picture. */
export const strikeGround = (h: Hit): void => void (hit = h);

/** Something small in the air: it flies, comes down, lies there for a while and is gone. */
type Bit = Flight & {
  on: boolean; born: number;
  /** Seconds after which it has come down, below 0 while it flies, and where that is. */
  down: number; rest: XYZ;
  /** Seconds it stays on the ground. */
  stay: number;
  wide: number; tall: number;
  /** A drop is drawn along its way, everything else turns around. */
  drop: boolean;
  axis: THREE.Vector3; turn: number; spin: number;
};
/** Piece of turf. All of its way is known from the start, so that it lands on its flat side. */
type Piece = Flight & { on: boolean; born: number; lands: number; size: number; turns: number; twist: number; stay: number; slide: number; at: XYZ; end: XYZ; lie: THREE.Quaternion; axis: THREE.Vector3; /** Comes down in the water. */ sunk: boolean };
type Puff = Flight & { born: number; life: number; size: number; show: number; seed: number };

const newBit = (): Bit => ({ on: false, born: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, drag: 1, wx: 0, wy: 0, down: -1, rest: [0, 0, 0], stay: 0, wide: 0, tall: 0, drop: false, axis: new THREE.Vector3(), turn: 0, spin: 0 });
const newPiece = (): Piece => ({ on: false, born: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, drag: 1, wx: 0, wy: 0, lands: 0, size: 0, turns: 0, twist: 0, stay: 0, slide: 0, at: [0, 0, 0], end: [0, 0, 0], lie: new THREE.Quaternion(), axis: new THREE.Vector3(), sunk: false });
const newPuff = (): Puff => ({ born: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, drag: 1, wx: 0, wy: 0, life: 0, size: 0, show: 0, seed: 0 });

/** Seconds a piece of turf still slides after it has come down. */
const SLIDE = 0.26;

/** Copies of one model that are put in place one by one. */
function copies(name: string, model: THREE.BufferGeometry, material: THREE.Material, many: number, order = 0): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(model, material, many);
  drawAlways(mesh);
  mesh.name = name;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(many * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
  mesh.renderOrder = order;
  mesh.visible = false;
  return mesh;
}

const dustMaterial = () =>
  new THREE.ShaderMaterial({
    uniforms: { uTint: { value: new THREE.Color() } },
    vertexShader: `attribute vec4 spot;
    attribute vec3 look;
    varying vec2 vAt;
    varying vec3 vLook;
    void main() {
      vAt = position.xy;
      // How solid it is, its height above the ground and a number of its own.
      vLook = vec3(look.x, spot.y - look.y + (position.x * viewMatrix[1][0] + position.y * viewMatrix[1][1]) * spot.w, look.z);
      vec4 at = viewMatrix * vec4(spot.xyz, 1.0);
      at.xy += position.xy * spot.w;
      gl_Position = projectionMatrix * at;
    }`,
    fragmentShader: `uniform vec3 uTint;
    varying vec2 vAt;
    varying vec3 vLook;
    void main() {
      float way = atan(vAt.y, vAt.x);
      float r = length(vAt) * (1.0 + 0.1 * sin(way * 3.0 + vLook.z) + 0.07 * sin(way * 5.0 - vLook.z * 2.0));
      // Lit from above, so that it looks like a small cloud.
      gl_FragColor = vec4(uTint * mix(vec3(0.86, 0.79, 0.68), vec3(1.0), smoothstep(-0.7, 0.5, vAt.y)), (1.0 - smoothstep(0.2, 0.95, r)) * vLook.x * smoothstep(0.0, 0.16, vLook.y));
      #include <colorspace_fragment>
    }`,
    transparent: true, depthWrite: false,
  });

/** Soft puffs that always face the camera and never cut into the ground. */
function dustCloud(): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute("spot", new THREE.InstancedBufferAttribute(new Float32Array(ROOM.dust * 4), 4).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute("look", new THREE.InstancedBufferAttribute(new Float32Array(ROOM.dust * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.instanceCount = 0;
  const m = forGood("dust", dustMaterial);
  const mesh = new THREE.Mesh(g, m);
  mesh.name = "strike-dust";
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  mesh.visible = false;
  return mesh;
}

/** Between two numbers, by chance. */
const some = (a: number, b: number) => a + (b - a) * Math.random();
const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
const UP = new THREE.Vector3(0, 1, 0);

/** Sand, turf, soil and drops that a stroke throws up, and the marks it leaves behind until the hole is over. */
export function Strike({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const kit = useMemo(() => {
    const round = brightMaterial(0.34);
    const solid = brightMaterial(0.12);
    /** Lies right on the ground without flickering, its edge runs out into it. */
    const flat = brightMaterial(0.08);
    Object.assign(flat, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const many = KEPT.many + SCRAPS;
    const top = copies("strike-turf", turfTop(), solid, many);
    const roots = copies("strike-roots", turfRoots(), solid, many);
    const meshes = {
      crumbs: copies("strike-crumbs", crumb(), round, ROOM.crumbs), blades: copies("strike-blades", blade(), round, ROOM.blades),
      top, roots, scars: copies("strike-scars", scar(), flat, KEPT.many, 3), dents: copies("strike-dents", dent(), flat, KEPT.many, 3),
    };
    for (const m of [meshes.scars, meshes.dents, top, roots]) m.receiveShadow = true;
    // Both halves of the turf always lie at the same place.
    roots.instanceMatrix = top.instanceMatrix;
    return {
      meshes, dust: dustCloud(), materials: [round, solid, flat],
      crumbs: Array.from({ length: ROOM.crumbs }, newBit), blades: Array.from({ length: ROOM.blades }, newBit),
      pieces: Array.from({ length: many }, newPiece), puffs: Array.from({ length: ROOM.dust }, newPuff),
      world: null as HoleWorld | null,
      /** Turf and marks go round in their places, the next one takes that of the oldest. */
      turf: 0, scars: 0, dents: 0,
      /** Until then something moves. */
      busy: 0,
    };
  }, []);
  useEffect(
    () => () => {
      for (const m of [...Object.values(kit.meshes), kit.dust]) m.geometry.dispose();
      for (const m of Object.values(kit.meshes)) m.dispose();
      for (const m of kit.materials) m.dispose();
    },
    [kit],
  );
  const tmp = useMemo(() => ({ o: new THREE.Object3D(), color: new THREE.Color(), q: new THREE.Quaternion(), v: new THREE.Vector3(), at: [0, 0, 0] as XYZ, next: [0, 0, 0] as XYZ }), []);

  // Everything the loop needs is made here, once for each hole.
  const play = useMemo(() => {
    const { meshes, dust, pieces } = kit;
    const { o, color, q, v, at, next } = tmp;
    const floor = terrain.floorAt;
    const flying = [{ mesh: meshes.crumbs, bits: kit.crumbs }, { mesh: meshes.blades, bits: kit.blades }];

    /** Turns the way up of something into the slope of the ground at a place. */
    const slope = (x: number, y: number, out: THREE.Quaternion) =>
      out.setFromUnitVectors(UP, v.set(floor(x - 0.14, y) - floor(x + 0.14, y), 0.28, floor(x, y + 0.14) - floor(x, y - 0.14)).normalize());
    const place = (mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number) => {
      o.position.set(x, z, -y);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    };
    const nothing = (mesh: THREE.InstancedMesh, i: number) => {
      o.scale.setScalar(0);
      place(mesh, i, 0, 0, 0);
    };

    return () => {
      const now = nowSeconds();
      if (kit.world !== world) {
        // The greenkeeper has been here: a new hole begins without a single mark.
        kit.world = world;
        kit.turf = kit.scars = kit.dents = kit.busy = 0;
        hit = null;
        for (const mesh of Object.values(meshes)) {
          mesh.visible = false;
          mesh.count = 0;
        }
        dust.visible = false;
        for (const p of pieces) p.on = false;
        for (let i = 0; i < pieces.length; i++) nothing(meshes.top, i);
      }

      if (hit) {
        throwUp(hit);
        hit = null;
      }
      // After a long hiccup the turf still has to get to its place.
      if (now > kit.busy && !pieces.some(isOn)) {
        meshes.crumbs.visible = meshes.blades.visible = dust.visible = false;
        return;
      }

      // --- crumbs, drops and blades -------------------------------------------------
      for (const { mesh, bits } of flying) {
        let any = false;
        for (let i = 0; i < mesh.count; i++) {
          const b = bits[i];
          if (!b.on) continue;
          any = true;
          const age = now - b.born;
          if (b.down < 0) {
            flyTo(b, age, at);
            const falling = b.vz * Math.exp(-b.drag * age) < (9.81 / b.drag) * (1 - Math.exp(-b.drag * age));
            const ground = falling || age > 0.4 ? floor(at[0], at[1]) + b.wide * 0.5 : -Infinity;
            if (at[2] <= ground) {
              b.down = age;
              b.rest[0] = at[0];
              b.rest[1] = at[1];
              b.rest[2] = ground;
            }
          }
          const lying = b.down >= 0;
          // What has come down sinks into the sand or between the blades.
          const s = lying ? 1 - smoothstep((age - b.down - b.stay) / 0.35) : Math.min(1, 0.35 + age * 14);
          if (lying && s <= 0) {
            b.on = false;
            nothing(mesh, i);
            continue;
          }
          const p = lying ? b.rest : at;
          if (b.drop && !lying) {
            flyTo(b, age + 0.02, next);
            o.quaternion.setFromUnitVectors(UP, v.set(next[0] - at[0], next[2] - at[2], at[1] - next[1]).normalize());
          } else if (lying && mesh === meshes.blades) o.quaternion.setFromAxisAngle(v.set(Math.cos(b.turn), 0, Math.sin(b.turn)), Math.PI / 2);
          else o.quaternion.setFromAxisAngle(b.axis, b.turn + b.spin * Math.min(age, lying ? b.down : age));
          o.scale.set(b.wide * s, b.tall * s, b.wide * s);
          place(mesh, i, p[0], p[1], p[2]);
        }
        mesh.visible = any;
        if (any) mesh.instanceMatrix.needsUpdate = true;
      }

      // --- turf -----------------------------------------------------------------------
      let moved = false;
      for (let i = 0; i < pieces.length; i++) {
        const p = pieces[i];
        if (!p.on) continue;
        moved = true;
        const age = now - p.born;
        const after = age - p.lands;
        const k = clamp(age / p.lands, 0, 1);
        const slid = clamp(after / SLIDE, 0, 1);
        if (after < 0) flyTo(p, age, at);
        else {
          // A last small hop, then it lies there.
          const go = slid * (2 - slid);
          for (let j = 0; j < 2; j++) at[j] = lerp(p.at[j], p.end[j], go);
          at[2] = floor(at[0], at[1]) + p.size * 0.12 + Math.sin(Math.PI * slid) * 0.07 * (1 - slid);
          if (p.sunk) {
            if (!world.lavaAt(at[0], at[1])) burst("splash", at[0], at[1], at[2], 6);
            p.on = false;
            nothing(meshes.top, i);
            continue;
          }
        }
        // It turns over and over and has just finished when it comes down.
        o.quaternion.copy(p.lie);
        o.quaternion.premultiply(q.setFromAxisAngle(UP, p.twist * (1 - k)));
        o.quaternion.premultiply(q.setFromAxisAngle(p.axis, after < 0 ? -p.turns * Math.PI * 2 * (1 - k) : Math.sin(Math.PI * slid) * 0.34 * (1 - slid)));
        const s = p.size * (1 - smoothstep((after - p.stay) / 0.4));
        o.scale.setScalar(s);
        place(meshes.top, i, at[0], at[1], at[2]);
        if (slid >= 1 && (p.stay === Infinity || s <= 0)) p.on = false;
      }
      if (moved) meshes.top.instanceMatrix.needsUpdate = true;

      // --- dust -------------------------------------------------------------------------
      if (dust.visible) {
        const spots = dust.geometry.getAttribute("spot") as THREE.InstancedBufferAttribute;
        const looks = dust.geometry.getAttribute("look") as THREE.InstancedBufferAttribute;
        let any = false;
        for (let i = 0; i < dust.geometry.instanceCount; i++) {
          const p = kit.puffs[i];
          const age = now - p.born;
          const k = clamp(age / p.life, 0, 1);
          flyTo(p, age, at);
          const ground = floor(at[0], at[1]);
          const size = p.size * (0.3 + 0.7 * (1 - (1 - k) ** 3));
          // Dust does not fall like a stone, it hangs in the air and slowly settles.
          const high = Math.max(ground + size * 0.35, at[2] + hover(p, age));
          spots.setXYZW(i, at[0], high, -at[1], size);
          looks.setXYZ(i, p.show * Math.min(1, age / 0.07) * (1 - smoothstep(k)), ground, p.seed);
          any ||= k < 1;
        }
        spots.needsUpdate = looks.needsUpdate = true;
        dust.visible = any;
        dust.material.uniforms.uTint.value.set("#fff4d2").multiply(sky.flat);
      }
    };

    /** Lets everything go at once. */
    function throwUp(h: Hit): void {
      const wet = shared.uWet.value;
      const bear = detail().bits;
      const { x, y, yaw, power, lie, at: born } = h;
      const spray = sprayOf({ ...h, wet }, bear);
      const ground = floor(x, y);
      const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
      const hard = clamp(power, 0, 1);
      // Right above the ground there is only a part of the wind.
      const [wx, wy] = windVector(world.wind).map((w) => w * 0.45);
      const sandy = lie === Surf.Bunker || lie === Surf.Path;
      let last = 0.5;

      /** Sends a bit off: `side` is the angle to the way of the ball, `up` the one to the ground. */
      const send = (b: Flight, speed: number, side: number, up: number, drag: number, air: number, off = 0.05) => {
        const flat = Math.cos(up) * speed;
        const [f, l] = [Math.cos(side) * flat, Math.sin(side) * flat];
        const [a, w] = [some(-0.4, 1) * off, some(-1, 1) * off];
        b.x = x + c * a - s * w;
        b.y = y + s * a + c * w;
        b.z = ground + 0.015;
        b.vx = c * f - s * l;
        b.vy = s * f + c * l;
        b.vz = Math.sin(up) * speed;
        b.drag = drag;
        b.wx = wx * air;
        b.wy = wy * air;
      };
      const loose = (b: Bit, wide: number, tall: number, stay: number, spin: number) => {
        b.on = true;
        b.born = born;
        b.down = -1;
        b.wide = wide;
        b.tall = tall;
        b.stay = stay;
        b.drop = false;
        b.axis.set(some(-1, 1), some(-0.4, 0.4), some(-1, 1)).normalize();
        b.turn = some(0, 6.28);
        b.spin = spin;
        last = Math.max(last, 2.6 + stay);
      };

      // --- crumbs
      const { crumbs, blades, scars, dents, top } = meshes;
      let n = 0;
      const heavy = lerp(1, 0.78, wet);
      // Sand leaves in jets that open like a fan, the ones in the middle go the farthest.
      const jets = 11;
      for (let i = 0; i < spray.sand; i++, n++) {
        const b = kit.crumbs[n];
        const jet = ((i % jets) + 0.5) / jets * 2 - 1;
        const far = Math.random() ** 0.7;
        const speed = (2.9 + 4.9 * hard) * heavy * (0.3 + 0.7 * far) * (1 - 0.32 * Math.abs(jet));
        send(b, speed, jet * 0.82 + some(-0.07, 0.07), 1.1 - 0.24 * Math.abs(jet) + some(-0.18, 0.14), lerp(1.1, 0.5, wet), 0.6, 0.09);
        const size = some(0.017, 0.042) * (1 + 0.3 * wet) * (i % 9 ? 1 : 1.5);
        // Most of it is sand among sand again, a few lumps stay lying on top.
        loose(b, size, size * some(0.7, 1), i % 5 ? some(0, 0.25) : some(2, 3.4), some(-9, 9));
        crumbs.setColorAt(n, color.set(lie === Surf.Path ? pick(GRAVEL) : pick(sandOf(world.course.theme))).lerp(wetTone.set(pick(WET_SAND)), lie === Surf.Path ? 0 : wet));
      }
      for (let i = 0; i < spray.soil; i++, n++) {
        const b = kit.crumbs[n];
        send(b, (1.7 + 3.1 * hard) * some(0.4, 1.05), some(-0.62, 0.62), some(0.55, 1.25), 0.7, 0.3, 0.07);
        const size = some(0.016, 0.038);
        loose(b, size * 1.15, size * some(0.7, 1), some(1.4, 3), some(-9, 9));
        crumbs.setColorAt(n, color.set(pick(world.frozen ? SNOW : SOIL)).multiplyScalar(1 - 0.25 * wet));
      }
      for (let i = 0; i < spray.drops; i++, n++) {
        const b = kit.crumbs[n];
        send(b, (2 + 2.6 * hard) * some(0.5, 1.1), some(-1.2, 1.2), some(0.6, 1.35), 0.5, 0.5, 0.08);
        const size = some(0.013, 0.022);
        loose(b, size, size * 2.1, 0, 0);
        b.drop = true;
        crumbs.setColorAt(n, color.set(pick(DROPS)));
      }
      crumbs.count = n;
      crumbs.instanceColor!.needsUpdate = true;

      // --- blades of grass
      const tones = turfOf(lie, world.frozen);
      const lush = 1 - 0.14 * wet;
      const longer = lie === Surf.Rough || lie === Surf.Tall || lie === Surf.Field || lie === Surf.Wetland ? 1.45 : 1;
      for (let i = 0; i < spray.blades; i++) {
        const b = kit.blades[i];
        send(b, (1.8 + 2.9 * hard) * some(0.4, 1.1), some(-0.75, 0.75), some(0.6, 1.35), some(1.4, 2.5), 0.7, 0.09);
        const size = some(0.11, 0.18) * longer;
        loose(b, size * 0.85, size, some(1.2, 2.6), some(-13, 13));
        blades.setColorAt(i, color.set(pick(tones)).multiplyScalar(lush * some(0.88, 1.08)));
      }
      blades.count = spray.blades;
      blades.instanceColor!.needsUpdate = true;

      // --- turf
      const keep = bear < 0.6 ? KEPT.few : KEPT.many;
      const turf = (i: number, size: number, stay: number, side: number) => {
        const p = pieces[i];
        send(p, (3.5 + 1.5 * hard) * some(0.92, 1.08) * (stay === Infinity ? 1 : some(0.6, 0.95)), side, some(0.78, 0.92), 0.35, 0.15, 0);
        p.x += c * size * 0.4;
        p.y += s * size * 0.4;
        p.on = true;
        p.born = born;
        p.size = size;
        p.stay = stay;
        p.lands = Math.max(0.2, landing(p, floor));
        flyTo(p, p.lands, p.at);
        const slide = some(0.12, 0.32);
        const way = Math.hypot(p.vx, p.vy) || 1;
        p.end = [p.at[0] + (p.vx / way) * slide, p.at[1] + (p.vy / way) * slide, 0];
        p.sunk = world.surfaceAt(p.at[0], p.at[1]) === Surf.Water;
        p.turns = pick([1, 2, 2]);
        p.twist = some(-2.4, 2.4);
        p.axis.set(-p.vy / way, 0, -p.vx / way);
        slope(p.end[0], p.end[1], p.lie).multiply(q.setFromAxisAngle(UP, yaw + some(-0.9, 0.9)));
        // Now and then the roots end up on top.
        if (Math.random() < 0.22) p.lie.multiply(q.setFromAxisAngle(v.set(1, 0, 0), Math.PI));
        top.setColorAt(i, color.set(tones[0]).multiplyScalar(lush));
        meshes.roots.setColorAt(i, color.setScalar(1 - 0.25 * wet));
        last = Math.max(last, p.lands + SLIDE + (stay === Infinity ? 0.1 : stay + 0.5));
      };
      if (spray.turf) {
        turf(kit.turf++ % keep, spray.turf, Infinity, some(-0.16, 0.12));
        for (let i = 0; i < Math.min(SCRAPS, spray.scraps); i++) turf(KEPT.many + i, spray.turf * some(0.28, 0.42), some(2, 3), some(0.12, 0.5) * (i % 2 ? 1 : -1));
        top.count = meshes.roots.count = pieces.length;
        top.visible = meshes.roots.visible = true;
        top.instanceColor!.needsUpdate = meshes.roots.instanceColor!.needsUpdate = true;
      }

      // --- mark on the ground
      if (spray.mark) {
        const [mesh, i] = spray.mark === "dent" ? [dents, kit.dents++] : [scars, kit.scars++];
        // The club goes on into the ground behind the ball, in the sand it gets there a little earlier.
        const ahead = spray.long * (spray.mark === "dent" ? 0.1 : 0.36);
        const [mx, my] = [x + c * ahead, y + s * ahead];
        slope(mx, my, o.quaternion).multiply(q.setFromAxisAngle(UP, yaw + some(-0.08, 0.08)));
        o.scale.set(spray.long, spray.long, spray.long * some(0.92, 1.12));
        place(mesh, i % keep, mx, my, floor(mx, my) + 0.004);
        mesh.setColorAt(i % keep, spray.mark === "dent" ? color.setRGB(1, 1, 1).lerp(wetTone.setRGB(0.72, 0.74, 0.72), wet) : color.setScalar(1 - 0.22 * wet));
        mesh.count = Math.min(keep, i + 1);
        mesh.visible = true;
        mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
      }

      // --- dust
      for (let i = 0; i < spray.dust; i++) {
        const p = kit.puffs[i];
        send(p, (1.6 + 4.6 * hard) * some(0.2, 1), some(-0.75, 0.75), some(0.35, 1.2), 3.2, 0.8, 0.08);
        p.born = born;
        p.life = some(1, 1.9);
        p.size = some(0.42, 0.8) * (0.7 + 0.3 * hard);
        p.show = some(0.5, 0.78) * (1 - 0.6 * wet);
        p.seed = some(0, 6.28);
      }
      dust.geometry.instanceCount = spray.dust;
      dust.visible = spray.dust > 0;
      if (sandy) last = Math.max(last, 2);
      kit.busy = born + last + 0.5;
    }
  }, [kit, tmp, world, terrain]);
  useFrame(play);

  return (
    <>
      {Object.values(kit.meshes).map((m) => <primitive key={m.name} object={m} />)}
      <primitive object={kit.dust} />
    </>
  );
}
const isOn = ({ on }: Piece): boolean => on;
const wetTone = new THREE.Color();
/** Lifts a puff of dust back up by most of the way it would have fallen. */
const hover = ({ drag }: Flight, age: number) => 0.93 * (9.81 / drag) * (age - (1 - Math.exp(-drag * age)) / drag);
