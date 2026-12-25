/** Colours of the ground. The courses that the game has made up have tones of their own and so has every landscape abroad, all others share the palette. */
import type { Theme } from "./course/types.ts";
import { C } from "./palette.ts";

const KEYS = [
  "rough", "rough2", "rough3", "outer", "outer2", "semi", "fairway", "fairwayRim", "fringe", "green", "greenRim", "tee", "teeRim",
  "sand", "sand2", "sandShade", "sandRim", "beach", "beachRim", "haze", "forest", "forest2", "wetland", "field", "path", "pathEdge", "road", "roadEdge", "rail",
  "water", "waterShallow", "waterDeep", "bed", "bed2", "bed3", "foam", "hill", "hill2", "cliff", "cliff2", "cliff3", "reed", "soil", "soilDark", "soilLight",
] as const;
export type Tone = (typeof KEYS)[number];
export type Tones = Record<Tone, string>;

const PLAIN = Object.fromEntries(KEYS.map((k) => [k, C[k]])) as Tones;
const OWN: Record<Theme, Partial<Tones>> = {
  // Thin grass on sandy ground between pines.
  rocks: {
    rough: "#83b04c", rough2: "#93bb54", rough3: "#6f9e48", outer: "#9db257", outer2: "#8ca54f", semi: "#9ccb58",
    sand: "#f4d6a0", sand2: "#e6bd80", sandShade: "#c08f5a", path: "#edd0a0", pathEdge: "#dfc08c", forest: "#7ba552", forest2: "#6c9a4d",
    hill: "#8fbf86", hill2: "#7fb27c", soil: "#a06c3e", soilLight: "#c08a54",
  },
  // Lush meadows, green water that carp have stirred up.
  ponds: {
    rough: "#5bac49", rough2: "#69b84f", rough3: "#4c9c47", outer: "#7cba58", outer2: "#6dad52",
    water: "#3aa99b", waterShallow: "#6fcfa6", waterDeep: "#1b7a80", bed: "#dfd39a", bed2: "#a9b97f", bed3: "#5f8a63", beach: "#e9dca8", beachRim: "#a9cf72",
  },
  // Late summer, the grass between the vineyards has dried up.
  vines: {
    rough: "#bdb653", rough2: "#cbbf5c", rough3: "#a8ab4c", outer: "#cfba62", outer2: "#bfab57", semi: "#b0c556", fairway: "#bfdd66", fairwayRim: "#dbe993",
    tee: "#c0dd6c", teeRim: "#dfeb9c", sandRim: "#dcdc8c", path: "#f5dfae", pathEdge: "#e8cb90", forest: "#8fae50", forest2: "#a2a94c",
    hill: "#b9c07a", hill2: "#a6b571", reed: "#b8b35a", soil: "#9a6236",
  },
  // Snow everywhere. Fairways are rolled flat, greens are ice.
  winter: {
    rough: "#e8f0f7", rough2: "#f4f8fc", rough3: "#dbe7f1", outer: "#eaf1f7", outer2: "#dde8f1", semi: "#d9e8ef",
    fairway: "#c9e8dc", fairwayRim: "#f2fbf7", fringe: "#c4e8da", green: "#9be3c8", greenRim: "#e2faf1", tee: "#bfe6d8", teeRim: "#f0fbf7",
    sand: "#eed9ae", sandRim: "#ffffff", beach: "#e6eff6", beachRim: "#f6fafd", haze: "#e3eef6",
    forest: "#dfe9f1", forest2: "#d3e0ea", wetland: "#d5e5e8", field: "#eef2f2", path: "#d8c8ae", pathEdge: "#e6e2da",
    water: "#a5d5e6", waterShallow: "#cfeaf3", waterDeep: "#6fb2cf", bed: "#b9dbe6", bed2: "#a3cbd9", bed3: "#82b3c8",
    hill: "#d5e5ee", hill2: "#c6dae6", reed: "#c9b98a", soil: "#d3e0ea", soilDark: "#b3c7d6", soilLight: "#ffffff",
  },
  // Birches and thin grass on black slag.
  heap: {
    rough: "#7f9d59", rough2: "#8da763", rough3: "#6b8953", outer: "#8a9860", outer2: "#788656", semi: "#93be5c",
    sand: "#77716d", sand2: "#625d5b", sandShade: "#46444a", sandRim: "#a5bd6c", path: "#9a9189", pathEdge: "#b0a89e", forest: "#6f9455", forest2: "#7f9a58",
    hill: "#8db08a", hill2: "#7fa27f", soil: "#4a4442", soilDark: "#35312f", soilLight: "#6b6360",
  },
  // Old parkland around the walls, dark water in the moat.
  castle: {
    rough: "#61b052", rough2: "#6fbb58", rough3: "#519f4c", outer: "#82b45a", outer2: "#73a852", path: "#e0d3b8", pathEdge: "#cabd9f",
    water: "#2f9c92", waterShallow: "#62c3a4", waterDeep: "#125f6c", bed: "#d8cc9e", bed2: "#9fb487", bed3: "#557f66", beach: "#e2d8b4", beachRim: "#a4cb74",
  },
  // Tall fescue that the wind and the salt have bleached, fairways on old dunes.
  links: {
    rough: "#a8b45a", rough2: "#bcbf66", rough3: "#8fa452", outer: "#b9b768", outer2: "#a6a95d", semi: "#a5c75a", fairway: "#b4dd69", fairwayRim: "#d3ec94",
    fringe: "#bfe772", tee: "#b9e06e", sand: "#f5e4b8", sand2: "#e8cf9b", sandShade: "#c9a673", sandRim: "#d9e298", beach: "#f3e6bd", beachRim: "#d0d18a",
    forest: "#7fa44f", forest2: "#8fae57", field: "#e6d080", path: "#eedfb4", pathEdge: "#ded0a0", hill: "#a3bd7f", hill2: "#94b178", soil: "#8f6a42",
    water: "#25b0bd", waterShallow: "#62d3cd", waterDeep: "#0c7d99",
  },
  // Green pastures up to the edge, dark rock below.
  cliffs: {
    rough: "#7fb350", rough2: "#92bf58", rough3: "#6ca34b", outer: "#98b95c", outer2: "#86ab54", semi: "#94cb58", fairway: "#aee066", fairwayRim: "#d0ee90",
    forest: "#66a850", forest2: "#5c9d4d", hill: "#86b978", hill2: "#79ae70", water: "#1fa9bf", waterShallow: "#58cfd2", waterDeep: "#0a7396",
  },
  // Dry grass in the shade of cork oaks and olives, white sand.
  maquis: {
    rough: "#a7b154", rough2: "#b8bc60", rough3: "#8fa24e", outer: "#c0b566", outer2: "#ada65b", semi: "#9fc85a", sand: "#fdf6e4", sand2: "#efe3c6", sandShade: "#d2bd94",
    sandRim: "#dfe79c", path: "#f3dcae", pathEdge: "#e3c896", forest: "#8aa550", forest2: "#a39f58", hill: "#a5b578", hill2: "#94a86e", soil: "#9a6238", soilLight: "#bd8553",
  },
};
const kept = new Map<Theme, Tones>();
export function tonesOf(theme: Theme | undefined): Tones {
  if (!theme) return PLAIN;
  let t = kept.get(theme);
  if (!t) kept.set(theme, (t = { ...PLAIN, ...OWN[theme] }));
  return t;
}
