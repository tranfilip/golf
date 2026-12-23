"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { C } from "@/game/palette";
import { SHORE_SCALE, type FlatMesh, type ShoreMap, type Terrain } from "@/game/terrain";
import type { HoleWorld } from "@/game/world";
import { SUN } from "./shadow";
import { breeze } from "./wind";

function geometry(m: FlatMesh, extra?: { name: string; data: Float32Array }): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(m.position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(m.normal, 3));
  g.setAttribute("color", new THREE.BufferAttribute(m.color, 3));
  if (extra) g.setAttribute(extra.name, new THREE.BufferAttribute(extra.data, 1));
  g.computeBoundingSphere();
  return g;
}

/** Grass with mowing patterns: stripes on fairways and tees, a chequerboard on greens. */
function landMaterial(along: number): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uAlong = { value: new THREE.Vector2(Math.cos(along), Math.sin(along)) };
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float mow;\nvarying vec3 vMow;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvMow = vec3(position.x, -position.z, mow);");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec2 uAlong;
        varying vec3 vMow;
        // -1 and 1 in turns, fading to 0 where the stripes would be thinner than a pixel.
        float stripe(float at, float wide) {
          float q = at / wide;
          float soft = max(0.001, fwidth(q));
          float tri = abs(fract(q * 0.5) * 2.0 - 1.0) - 0.5;
          return clamp(tri / soft, -1.0, 1.0) * (1.0 - smoothstep(0.35, 0.9, soft));
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        if (vMow.z > 0.5) {
          float f = dot(vMow.xy, uAlong);
          float w = dot(vMow.xy, vec2(-uAlong.y, uAlong.x));
          float tone = vMow.z < 1.5 ? stripe(w, 5.5) * 0.045 : vMow.z < 2.5 ? stripe(w, 1.7) * stripe(f, 1.7) * 0.028 : stripe(f, 1.3) * 0.045;
          diffuseColor.rgb *= 1.0 + tone;
        }`,
      );
  };
  return mat;
}

/** The map is data for the shader, nothing of it is ever drawn as a picture. */
function shoreTexture(m: ShoreMap): THREE.DataTexture {
  const t = new THREE.DataTexture(m.data, m.w, m.h, THREE.RedFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/** Water: facets that tilt with small waves, a white edge at the bank, drifting ripples and glints of the sun. Flat colours only. */
function waterMaterial(map: ShoreMap, texture: THREE.Texture): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = breeze;
    shader.uniforms.uFoam = { value: new THREE.Color(C.foam) };
    shader.uniforms.uSky = { value: new THREE.Color("#8be4ea") };
    shader.uniforms.uSun = { value: SUN };
    shader.uniforms.uShore = { value: texture };
    shader.uniforms.uArea = { value: new THREE.Vector4(map.x - 0.5, map.y - 0.5, map.w, map.h) };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float calm;\nuniform float uTime;\nvarying vec3 vSpot;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        transformed.y += calm * (sin(uTime * 1.1 + position.x * 0.42 + position.z * 0.23) + sin(uTime * 0.83 - position.x * 0.19 + position.z * 0.47)) * 0.075;
        vSpot = vec3(position.x, -position.z, transformed.y);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uTime;
        uniform vec3 uFoam;
        uniform vec3 uSky;
        uniform vec3 uSun;
        uniform vec4 uArea;
        uniform sampler2D uShore;
        varying vec3 vSpot;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        // Short dashes that swim along the wind, each in a cell of its own.
        float dashes(vec2 p, float size, float speed, float share) {
          vec2 q = p / vec2(size * 2.6, size);
          float row = floor(q.y);
          q.x += uTime * speed + hash(vec2(row, 3.0)) * 7.0;
          vec2 id = floor(q);
          vec2 f = fract(q) - 0.5;
          float h = hash(id);
          float life = 0.5 + 0.5 * sin(uTime * (0.6 + h) + h * 40.0);
          float len = 0.40 * life * step(h, share);
          float bow = f.y - 0.10 * cos(f.x * 5.0) + (h - 0.5) * 0.4;
          vec2 soft = max(vec2(0.002), fwidth(q));
          float body = 1.0 - smoothstep(len - soft.x, len + soft.x, abs(f.x));
          float thin = 1.0 - smoothstep(0.055, 0.055 + soft.y, abs(bow));
          return body * thin * (1.0 - smoothstep(0.25, 0.7, soft.y));
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 spot = (vSpot.xy - uArea.xy) / uArea.zw;
        // Past the map the river simply goes on.
        float known = step(0.0, min(min(spot.x, spot.y), min(1.0 - spot.x, 1.0 - spot.y)));
        float bank = mix(8.0, texture2D(uShore, spot).r * ${(255 / SHORE_SCALE).toFixed(3)} - 2.0, known);
        float soft = max(0.02, fwidth(bank));
        float wob = sin(vSpot.x * 0.9 + uTime * 0.9) * 0.10 + sin(vSpot.y * 1.3 - uTime * 0.7) * 0.10;
        // Lighter shallows in one flat step.
        diffuseColor.rgb = mix(diffuseColor.rgb, uSky, 0.34 * (1.0 - smoothstep(1.5 + wob - soft * 0.5, 1.5 + wob + soft * 0.5, bank)));
        float open = smoothstep(1.2, 2.2, bank);
        float glide = max(dashes(vSpot.xy, 1.5, 0.05, 0.34), dashes(vSpot.yx * vec2(0.96, 1.0) + 31.0, 2.7, -0.03, 0.22));
        diffuseColor.rgb = mix(diffuseColor.rgb, uSky, glide * open * 0.75);
        float rim = 0.5 + wob + 0.10 * sin(uTime * 1.1);
        float edge = 1.0 - smoothstep(rim - soft * 0.5, rim + soft * 0.5, bank);
        float run = 2.0 + 0.35 * sin(uTime * 0.55 + vSpot.x * 0.05) + wob;
        float line = smoothstep(run - soft * 0.5, run + soft * 0.5, bank) * (1.0 - smoothstep(run + 0.2, run + 0.2 + soft, bank));
        line *= min(1.0, 0.3 / soft);
        diffuseColor.rgb = mix(diffuseColor.rgb, uFoam, max(edge, line * 0.6));`,
      )
      .replace(
        "#include <opaque_fragment>",
        `// Facets that happen to mirror the sun flash up, more of them towards the horizon.
        vec3 eye = normalize(vViewPosition);
        vec3 sun = normalize((viewMatrix * vec4(uSun, 0.0)).xyz);
        vec2 cell = floor(vSpot.xy * vec2(0.9, 1.3));
        vec2 inside = fract(vSpot.xy * vec2(0.9, 1.3)) - 0.5;
        float spark = hash(cell);
        vec3 tilt = normalize(normal + (viewMatrix * vec4(spark - 0.5, 0.0, hash(cell + 7.0) - 0.5, 0.0)).xyz * 0.42);
        float glint = step(0.93, dot(reflect(-sun, tilt), eye)) * step(0.35, sin(uTime * (1.4 + spark) + spark * 50.0));
        glint *= step(abs(inside.x) + abs(inside.y) * 2.2, 0.32) * open;
        outgoingLight = mix(outgoingLight, uFoam, glint);
        #include <opaque_fragment>`,
      );
  };
  return mat;
}

export function Ground({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const parts = useMemo(
    () => ({
      land: geometry(terrain.land, { name: "mow", data: terrain.land.mow }),
      water: geometry(terrain.water, { name: "calm", data: terrain.water.calm }),
      ribbons: geometry(terrain.ribbons),
    }),
    [terrain],
  );
  const mats = useMemo(() => {
    const map = shoreTexture(terrain.shore);
    const [a, b] = world.hole.line;
    return {
      map,
      land: landMaterial(Math.atan2(b[1] - a[1], b[0] - a[0])),
      water: waterMaterial(terrain.shore, map),
      ribbons: new THREE.MeshLambertMaterial({
        vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }),
    };
  }, [world, terrain]);
  useEffect(() => () => Object.values(parts).forEach((g) => g.dispose()), [parts]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  useFrame((_, dt) => void (breeze.value += Math.min(dt, 0.1)));

  return (
    <group>
      <mesh geometry={parts.land} material={mats.land} receiveShadow />
      {terrain.water.position.length > 0 && <mesh geometry={parts.water} material={mats.water} receiveShadow />}
      {terrain.ribbons.position.length > 0 && <mesh geometry={parts.ribbons} material={mats.ribbons} receiveShadow />}
    </group>
  );
}
