"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { C } from "@/game/palette";
import { SHORE_SCALE, type FlatMesh, type ShoreMap, type Terrain } from "@/game/terrain";

function geometry(m: FlatMesh): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(m.position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(m.normal, 3));
  g.setAttribute("color", new THREE.BufferAttribute(m.color, 3));
  g.computeBoundingSphere();
  return g;
}

/** The map is data for the shader, nothing of it is ever drawn as a picture. */
function shoreTexture(m: ShoreMap): THREE.DataTexture {
  const t = new THREE.DataTexture(m.data, m.w, m.h, THREE.RedFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/** Water with a hard white edge that breathes against the bank. Flat colours only. */
function waterMaterial(time: { value: number }, map: ShoreMap, texture: THREE.Texture): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uFoam = { value: new THREE.Color(C.foam) };
    shader.uniforms.uShore = { value: texture };
    shader.uniforms.uArea = { value: new THREE.Vector4(map.x - 0.5, map.y - 0.5, map.w, map.h) };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vSpot;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSpot = vec2(position.x, -position.z);");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uTime;
        uniform vec3 uFoam;
        uniform vec4 uArea;
        uniform sampler2D uShore;
        varying vec2 vSpot;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 spot = (vSpot - uArea.xy) / uArea.zw;
        // Past the map the river simply goes on.
        float known = step(0.0, min(min(spot.x, spot.y), min(1.0 - spot.x, 1.0 - spot.y)));
        float bank = mix(8.0, texture2D(uShore, spot).r * ${(255 / SHORE_SCALE).toFixed(3)} - 2.0, known);
        float soft = max(0.02, fwidth(bank));
        float wob = sin(vSpot.x * 0.9 + uTime * 0.9) * 0.10 + sin(vSpot.y * 1.3 - uTime * 0.7) * 0.10;
        float rim = 0.5 + wob + 0.10 * sin(uTime * 1.1);
        float edge = 1.0 - smoothstep(rim - soft * 0.5, rim + soft * 0.5, bank);
        float run = 2.0 + 0.35 * sin(uTime * 0.55 + vSpot.x * 0.05) + wob;
        float line = smoothstep(run - soft * 0.5, run + soft * 0.5, bank) * (1.0 - smoothstep(run + 0.2, run + 0.2 + soft, bank));
        line *= min(1.0, 0.3 / soft);
        diffuseColor.rgb = mix(diffuseColor.rgb, uFoam, max(edge, line * 0.6));`,
      );
  };
  return mat;
}

export function Ground({ terrain }: { terrain: Terrain }) {
  const time = useMemo(() => ({ value: 0 }), []);
  const parts = useMemo(
    () => ({
      land: geometry(terrain.land),
      water: geometry(terrain.water),
      ribbons: geometry(terrain.ribbons),
    }),
    [terrain],
  );
  const mats = useMemo(() => {
    const map = shoreTexture(terrain.shore);
    return {
      map,
      land: new THREE.MeshLambertMaterial({ vertexColors: true }),
      water: waterMaterial(time, terrain.shore, map),
      ribbons: new THREE.MeshLambertMaterial({
        vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }),
    };
  }, [terrain, time]);
  useEffect(() => () => Object.values(parts).forEach((g) => g.dispose()), [parts]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  useFrame((_, dt) => void (time.value += Math.min(dt, 0.1)));

  return (
    <group>
      <mesh geometry={parts.land} material={mats.land} receiveShadow />
      {terrain.water.position.length > 0 && <mesh geometry={parts.water} material={mats.water} receiveShadow />}
      {terrain.ribbons.position.length > 0 && <mesh geometry={parts.ribbons} material={mats.ribbons} receiveShadow />}
    </group>
  );
}
