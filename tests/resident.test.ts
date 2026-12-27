/** Everything of a hole stays in use on the graphics chip, and nothing there changes its size. */
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { grouped, isKept, keep, letGo, paired, ROUND, takeTurns } from "../src/scene/resident.ts";
import { modelOut, refill, roomy, type Model } from "../src/scene/packed.ts";

const list = (corners: number, size = 3) => new THREE.BufferAttribute(new Float32Array(corners * size), size);
const faces = (...corners: number[]) => new THREE.BufferAttribute(new Uint16Array(corners), 1);

describe("the anchors", () => {
  it("read lists of one kind together, sixteen at once, and leave none out", () => {
    const lists = [...Array.from({ length: 20 }, (_, i) => list(10 + i)), list(8, 2), new THREE.BufferAttribute(new Uint8Array(36), 4, true)];
    const all = grouped(lists);
    expect(new Set(all.flatMap((g) => g.lists))).toEqual(new Set(lists));
    for (const { lists: mine, corners } of all) {
      expect(mine).toHaveLength(16);
      expect(new Set(mine.map((l) => `${l.itemSize} ${l.array.constructor.name}`)).size).toBe(1);
      expect(corners).toBe(Math.min(...mine.map((l) => l.count)));
    }
  });
  it("never let a face reach for a corner that is not there", () => {
    const groups = grouped([list(400), list(6, 2)]);
    const all = [faces(300, 301, 302), faces(0, 1, 2), faces(3, 4, 5), faces(0, 1, 399)];
    const pairs = paired(all, groups);
    expect(new Set(pairs.map((p) => p.faces).filter(Boolean))).toEqual(new Set(all));
    expect(new Set(pairs.map((p) => p.group))).toEqual(new Set(groups));
    for (const { faces: index, group } of pairs) if (index) expect(Math.max(...(index.array as Uint16Array).slice(0, 3))).toBeLessThan(group.corners);
  });
  it("have each their turn within a few pictures, for things out of the picture as well", () => {
    const scene = new THREE.Scene();
    const things = Array.from({ length: 40 }, (_, i) => {
      const g = new THREE.BufferGeometry().setAttribute("position", list(30 + i));
      const more = [list(30 + i, 2), new THREE.BufferAttribute(new Uint16Array(30 + i), 1)];
      g.setAttribute("uv", more[0]).setAttribute(`own${i}`, more[1]).setIndex(faces(0, 1, 2, 3, 4, 5));
      const mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial(), 3);
      mesh.visible = i % 2 > 0;
      scene.add(mesh);
      return mesh;
    });
    keep({ properties: { get: () => ({}) } } as unknown as THREE.WebGLRenderer, scene);
    const wanted = new Set(things.flatMap((m) => [...Object.values(m.geometry.attributes), m.geometry.index!, m.instanceMatrix]));
    const anchors: THREE.Mesh[] = [];
    scene.traverse((o) => void (o.name === "anchor" && anchors.push(o as THREE.Mesh)));
    const used = () => anchors.filter((a) => a.visible).flatMap(({ geometry }) => [...Object.values(geometry.attributes), geometry.index]).map((a) => (a && "data" in a ? a.data : a));
    takeTurns();
    expect(anchors.every((a) => a.visible)).toBe(true);
    for (let i = 0; i < 20; i++) takeTurns();
    const seen = new Set<unknown>();
    for (let i = 0; i < ROUND; i++) {
      takeTurns();
      used().forEach((a) => seen.add(a));
    }
    for (const a of wanted) expect(seen.has(a)).toBe(true);
    expect(isKept(things[0].geometry)).toBe(true);
    // Whatever is thrown away must not be read again, not even once.
    things[1].geometry.dispose();
    takeTurns();
    expect(scene.children).toHaveLength(things.length);
    scene.remove(things.splice(1, 1)[0]);
    for (let i = 0; i < 20; i++) takeTurns();
    expect(isKept(things[0].geometry)).toBe(true);
    letGo();
    expect(isKept(things[0].geometry)).toBe(false);
    expect(scene.children).toHaveLength(things.length);
    // They have only borrowed the lists.
    expect(things[0].geometry.getAttribute("position")).toBeTruthy();
  });
});

describe("the shadows after the sun has moved", () => {
  const model = (corners: number, index: number[]): Model => ({
    data: [{ name: "position", array: new Float32Array(corners * 3).fill(index.length), size: 3, normalized: false }],
    index: new Uint16Array(index), ball: [index.length, 0, 0, 1],
  });
  it("go into the memory that is there already", () => {
    const shape = modelOut(roomy(model(4, [0, 1, 2, 1, 2, 3]), 9));
    const [position, index] = [shape.getAttribute("position"), shape.index!];
    const { version } = index;
    expect(refill(shape, roomy(model(4, [0, 1, 2]), 9))).toBe(true);
    expect(shape.getAttribute("position")).toBe(position);
    expect(shape.index).toBe(index);
    expect(index.version).toBe(version + 1);
    expect([...index.array]).toEqual([0, 1, 2, 0, 0, 0, 0, 0, 0]);
    expect(position.getX(0)).toBe(3);
    expect(shape.boundingSphere!.center.x).toBe(3);
  });
  it("leave everything as it is when they do not fit", () => {
    const shape = modelOut(model(4, [0, 1, 2]));
    expect(refill(shape, model(5, [0, 1, 2]))).toBe(false);
    expect(refill(shape, model(4, [0, 1, 2, 1, 2, 3]))).toBe(false);
    expect(shape.getAttribute("position").getX(0)).toBe(3);
  });
});
