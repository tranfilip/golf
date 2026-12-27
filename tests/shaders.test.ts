import * as THREE from "three";
import { describe, expect, it } from "vitest";
import "../src/scene/film.ts";
import "../src/scene/shadow.ts";

// All of these are changes to the shaders of three, which a new version of it may write in another way.
describe("the soft shadows", () => {
  const code = THREE.ShaderChunk.shadowmap_pars_fragment;
  const soft = code.slice(code.indexOf("shadowRadius <= 0.0"), code.indexOf("return mix( 1.0, shadow, shadowIntensity )"));
  it("take three samples, and two more only at an edge", () => {
    expect(soft).toMatch(/^shadowRadius <= 0\.0 \) shadow = texture\( shadowMap, shadowCoord\.xyz \);\s*else \{/);
    expect([...soft.matchAll(/vogelDiskSample\( (\d), 5, 0\.6 \)/g)].map((m) => m[1]).join("")).toBe("23401");
  });
  it("are not turned at random", () => expect(soft).not.toContain("phi )"));
});
