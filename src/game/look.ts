/** Colours of the ground. The courses that the game has made up have tones of their own and so has every landscape abroad, all others share the palette. */
import type { Theme } from "./course/types.ts";
import { C } from "./palette.ts";

const KEYS = [
  "rough", "rough2", "rough3", "outer", "outer2", "semi", "fairway", "fairwayRim", "fringe", "green", "greenRim", "tee", "teeRim",
  "sand", "sand2", "sandShade", "sandRim", "beach", "beachRim", "forest", "forest2", "wetland", "field", "path", "pathEdge", "road", "roadEdge", "rail",
  "tall", "tall2", "tall3",
  "water", "waterShallow", "waterDeep", "bed", "bed2", "bed3", "foam", "hill", "hill2", "cliff", "cliff2", "cliff3", "reed", "soil", "soilDark", "soilLight",
] as const;
export type Tone = (typeof KEYS)[number];
export type Tones = Record<Tone, string>;

/**
 * What grows and lies on the ground: deep rough, a fairway that is a little lighter, greens lighter still, warm sand and
 * dark clear water. The light and the film of the scene are made for these tones, see skylight.ts and film.ts. Every
 * landscape below keeps to the same steps from one to the next, so that no course looks paler than another.
 */
const PLAIN: Tones = {
  ...(Object.fromEntries(KEYS.map((k) => [k, C[k]])) as Tones),
  rough: "#437f35", rough2: "#528c3b", rough3: "#346f31", tall: "#a19246", tall2: "#667c38", tall3: "#d2bc7c", outer: "#568c40", outer2: "#4a7f3c",
  semi: "#5d9a3e", fairway: "#6dab3e", fairwayRim: "#93c45c", fringe: "#82bd48", green: "#a0d05a", greenRim: "#bbdf80", tee: "#77b443", teeRim: "#a0cd69",
  sand: "#ecd29a", sand2: "#dfba7c", sandShade: "#b98f5a", sandRim: "#adcb70", beach: "#e4cf98", beachRim: "#8fb75e",
  forest: "#397b3d", forest2: "#32713a", wetland: "#4d8f5e", field: "#cfb157", path: "#dbc08a", pathEdge: "#bda972", road: "#9ca3a3", roadEdge: "#b9beb9",
  water: "#1d8a90", waterShallow: "#58baa6", waterDeep: "#0e5568", bed: "#d5c795", bed2: "#94ab7e", bed3: "#4c7760", hill: "#4f8447", hill2: "#437741", reed: "#6f9c44",
};
const OWN: Record<Theme, Partial<Tones>> = {
  // Thin grass on sandy ground between pines.
  rocks: {
    rough: "#4f7f36", rough2: "#5e8b3b", rough3: "#406f32", outer: "#6f8541", outer2: "#61783c", semi: "#669a40",
    sand: "#e8c48a", sand2: "#d6a76a", sandShade: "#a87a48", path: "#d6b47c", pathEdge: "#bf9c68", forest: "#547c3c", forest2: "#497038",
    hill: "#597f49", hill2: "#4d7343", soil: "#935f35", soilLight: "#b07c49",
  },
  // Lush meadows, green water that carp have stirred up.
  ponds: {
    rough: "#3d7d38", rough2: "#4b8a3d", rough3: "#306d33", outer: "#4f8a42", outer2: "#447d3e",
    water: "#2a8a80", waterShallow: "#5fb78f", waterDeep: "#155f66", bed: "#c9bd85", bed2: "#8fa067", bed3: "#4f7853", beach: "#d6c890", beachRim: "#86ae5a",
  },
  // Late summer, the grass between the vineyards has dried up.
  vines: {
    rough: "#657f36", rough2: "#758b3d", rough3: "#546f32", outer: "#988d42", outer2: "#877e3c", semi: "#74983e", fairway: "#7ca83f", fairwayRim: "#a1c160",
    tee: "#85b045", teeRim: "#a8c76c", sandRim: "#b3bb6c", path: "#dcc088", pathEdge: "#c4a66c", forest: "#66803a", forest2: "#757c38",
    hill: "#7f8849", hill2: "#6f7c43", reed: "#928e44", soil: "#8c562e",
  },
  // Snow everywhere. Fairways are rolled flat, greens are ice.
  winter: {
    rough: "#dfe9f3", rough2: "#ecf3fa", rough3: "#cfdeeb", tall: "#cfc094", tall2: "#d3dfe8", tall3: "#e2d2a4", outer: "#dfe9f3", outer2: "#d0dfeb", semi: "#c9dde8",
    fairway: "#b2dace", fairwayRim: "#e4f5ef", fringe: "#a9dac8", green: "#7ed0b2", greenRim: "#cdf0e3", tee: "#a6d8c6", teeRim: "#e2f4ee",
    sand: "#e2c58f", sandRim: "#f4f7fa", beach: "#d9e6f0", beachRim: "#ebf2f8",
    forest: "#cfdeea", forest2: "#c0d3e2", wetland: "#c2d8de", field: "#e2e8ea", path: "#c8b392", pathEdge: "#d8d1c4",
    water: "#86c2da", waterShallow: "#b8deec", waterDeep: "#4f98bd", bed: "#a2cbd9", bed2: "#8abacb", bed3: "#6aa0b7",
    hill: "#c4d8e6", hill2: "#b2cbdc", reed: "#b5a372", soil: "#c3d4e1", soilDark: "#a0b8ca", soilLight: "#f4f8fb",
  },
  // Birches and thin grass on black slag.
  heap: {
    rough: "#4f7738", rough2: "#5d823f", rough3: "#406633", tall: "#a29157", tall2: "#6d7340", tall3: "#c8b684", outer: "#66743f", outer2: "#576538", semi: "#6a9642",
    sand: "#69625e", sand2: "#55504e", sandShade: "#3a383d", sandRim: "#839c50", path: "#857b72", pathEdge: "#978c81", forest: "#4f7440", forest2: "#5d783f",
    hill: "#5d7f55", hill2: "#51714c", soil: "#413b39", soilDark: "#2e2a28", soilLight: "#5e5653",
  },
  // Old parkland around the walls, dark water in the moat.
  castle: {
    rough: "#417d38", rough2: "#4f8a3d", rough3: "#326e33", outer: "#588a43", outer2: "#4c7e3e", path: "#cbbb99", pathEdge: "#b1a27f",
    water: "#23857f", waterShallow: "#54ac8e", waterDeep: "#0e505d", bed: "#c3b683", bed2: "#869c6e", bed3: "#456d56", beach: "#d0c497", beachRim: "#86ad5b",
  },
  // Juicy green on black ash, the banks of the lava are bare basalt.
  volcano: {
    rough: "#47803a", rough2: "#568e3d", rough3: "#397036", tall: "#8a8a4a", tall2: "#5c763c", tall3: "#b3a871", outer: "#4b5b3c", outer2: "#434c39", semi: "#5b9c3c", fairway: "#64b03a", fairwayRim: "#8ccb58",
    fringe: "#7ac445", green: "#9ad958", greenRim: "#b6e67c", tee: "#70ba41", teeRim: "#9bd267",
    sand: "#55504f", sand2: "#464243", sandShade: "#2d2b2e", sandRim: "#77934a", beach: "#433e40", beachRim: "#443f3d", path: "#7d7470", pathEdge: "#8f8680", forest: "#4a4f3c", forest2: "#3f4338",
    hill: "#4a5540", hill2: "#3f4539", soil: "#4c464a", soilDark: "#3b363a", soilLight: "#635a5b",
    water: "#17839c", waterShallow: "#4bb7b8", waterDeep: "#0a5471", bed: "#57514f", bed2: "#454546", bed3: "#333a3c",
  },
  // Fresh grass up to the edge, below it bare earth and warm stone.
  sky: {
    rough: "#4a8a3c", rough2: "#5a9841", rough3: "#3b7a36", tall: "#a9a24e", tall2: "#6c8a3f", tall3: "#dcc983", outer: "#5c9645", outer2: "#4f8840", semi: "#64a342", fairway: "#74b542", fairwayRim: "#9ccc62",
    fringe: "#89c54d", green: "#a8d862", greenRim: "#c3e68a", tee: "#7fbd49", teeRim: "#a8d372",
    sand: "#f0dcae", sand2: "#e2c48e", sandShade: "#bd9868", sandRim: "#b4cf78", beach: "#a68a68", beachRim: "#86803f", path: "#dccdb0", pathEdge: "#c1b292", forest: "#44843f", forest2: "#3a7839",
    hill: "#55904a", hill2: "#4a8343", soil: "#80603f", soilDark: "#64482f", soilLight: "#9a7850", cliff: "#a48d78", cliff2: "#887363", cliff3: "#bfa78c",
    water: "#2a9cae", waterShallow: "#74cfc8", waterDeep: "#116a86", bed: "#d3c79c", bed2: "#93aa86", bed3: "#55806f",
  },
  // Tall fescue that the wind and the salt have dried, fairways on old dunes.
  links: {
    rough: "#4f7f38", rough2: "#5f8b3e", rough3: "#406f33", tall: "#a89548", tall2: "#6f7f3a", tall3: "#d6c080", outer: "#728646", outer2: "#637a40", semi: "#669a40", fairway: "#72ab3f", fairwayRim: "#97c35d",
    fringe: "#85bd49", tee: "#7bb344", sand: "#ead29d", sand2: "#dab97f", sandShade: "#b18c59", sandRim: "#b3c26f", beach: "#dfcb97", beachRim: "#a2ac62",
    forest: "#557c3c", forest2: "#638441", field: "#c2a955", path: "#d3be8b", pathEdge: "#b8a774", hill: "#66834a", hill2: "#587643", soil: "#80592f",
    water: "#1c8598", waterShallow: "#55b8b4", waterDeep: "#0b5774",
  },
  // Green pastures up to the edge, dark rock below.
  cliffs: {
    rough: "#477f36", rough2: "#568c3c", rough3: "#377032", outer: "#5f8942", outer2: "#527d3d", semi: "#62993f", fairway: "#6fab3e", fairwayRim: "#95c45c",
    forest: "#437d3c", forest2: "#3a7239", hill: "#548349", hill2: "#487642", water: "#16819a", waterShallow: "#4fb6ba", waterDeep: "#085272",
  },
  // Dry grass in the shade of cork oaks and olives, pale sand.
  maquis: {
    rough: "#567f37", rough2: "#66893d", rough3: "#456f33", outer: "#7f8443", outer2: "#6f773d", semi: "#6a983f", sand: "#efe0bd", sand2: "#deca9f", sandShade: "#b99c6c",
    sandRim: "#b5c572", path: "#d9bb84", pathEdge: "#c2a26c", forest: "#5f7c3a", forest2: "#727a3f", hill: "#6d8049", hill2: "#5e7342", soil: "#8c5730", soilLight: "#ad7546",
  },
};
const kept = new Map<Theme, Tones>();
export function tonesOf(theme: Theme | undefined): Tones {
  if (!theme) return PLAIN;
  let t = kept.get(theme);
  if (!t) kept.set(theme, (t = { ...PLAIN, ...OWN[theme] }));
  return t;
}
