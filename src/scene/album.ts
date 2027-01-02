/**
 * From where each course is seen on the home page, see shots.ts. These views have been picked by hand from the best ones that scripts/find-views.mjs
 * has found. A new course needs one here too.
 */
import type { Cut } from "../lib/pictures.ts";
import type { Lens, Stand } from "./shots.ts";

/** Hole, turn in degrees, metres to the green, and how steeply the camera looks down if it is not what the cut usually has. */
type Look = readonly [hole: number, turn: number, dist: number, pitch?: number];
type Views = { tall: Look; wide: Look; card: Look };

export const ALBUM: Record<string, Views> = {
  "black-bridge": { tall: [15, -150, 85], wide: [10, -75, 120], card: [18, 25, 100, 22] },
  hodkovicky: { tall: [3, 20, 85], wide: [9, -20, 120], card: [9, 5, 118, 24] },
  hostivar: { tall: [12, -20, 120], wide: [16, -20, 120], card: [12, -71, 92, 25] },
  zbraslav: { tall: [9, 0, 120], wide: [15, -45, 85], card: [16, 25, 100, 22] },
  hluboka: { tall: [18, 20, 85], wide: [8, -110, 85], card: [8, 25, 100, 22] },
  "hluboka-9": { tall: [5, 110, 120], wide: [5, 150, 120], card: [9, 25, 100, 22] },
  austerlitz: { tall: [16, -110, 85], wide: [17, -20, 85], card: [18, 25, 100, 22] },
  "karlovy-vary": { tall: [4, 150, 120], wide: [1, -75, 85], card: [13, 25, 100, 22] },
  kynzvart: { tall: [2, -110, 120], wide: [15, 45, 120], card: [14, 25, 100, 22] },
  sokolov: { tall: [6, -110, 120], wide: [6, -45, 120], card: [18, 25, 100, 22] },
  "marianske-lazne": { tall: [17, 20, 85], wide: [10, 0, 85], card: [16, 25, 100, 22] },
  malevil: { tall: [8, 20, 85], wide: [6, -20, 85], card: [12, 25, 100, 22] },
  ypsilon: { tall: [17, -20, 120], wide: [8, 0, 120], card: [17, -8, 120, 20] },
  ostravice: { tall: [4, 20, 120], wide: [4, 45, 85], card: [2, 25, 100, 22] },
  "celadna-new": { tall: [18, -75, 85], wide: [18, 20, 85], card: [16, 25, 100, 22] },
  celadna: { tall: [15, -75, 120], wide: [18, -45, 85], card: [18, 25, 100, 22] },
  lipiny: { tall: [6, -20, 85], wide: [9, 45, 85], card: [7, 25, 100, 22] },
  silherovice: { tall: [7, 0, 85], wide: [12, 150, 85], card: [18, 25, 100, 22] },
  ropice: { tall: [17, -45, 120], wide: [17, 0, 85], card: [17, 25, 100, 22] },
  "ropice-akademie": { tall: [5, -20, 120], wide: [3, 110, 120], card: [5, 25, 100, 22] },
  "ropice-ocelova": { tall: [4, 20, 120], wide: [4, 0, 120], card: [4, 25, 100, 22] },
  "silherovice-9": { tall: [2, 20, 85], wide: [1, 75, 85], card: [9, 25, 100, 22] },
  bohdanec: { tall: [4, 75, 85], wide: [8, -20, 120], card: [18, 25, 100, 22] },
  greensgate: { tall: [5, 45, 85], wide: [10, 75, 85], card: [11, 25, 100, 22] },
  "greensgate-akademie": { tall: [5, -75, 85], wide: [1, 0, 85], card: [4, 25, 100, 22] },
  albatross: { tall: [18, -20, 85], wide: [9, 0, 85], card: [18, 25, 100, 22] },
  beroun: { tall: [9, -45, 85], wide: [18, -20, 85], card: [7, 25, 100, 22] },
  "casa-serena": { tall: [11, -20, 85], wide: [11, -75, 120], card: [11, 25, 100, 22] },
  mstetice: { tall: [3, 0, 85], wide: [12, 75, 120], card: [3, 25, 100, 22] },
  berovice: { tall: [2, -20, 85], wide: [1, 75, 85], card: [16, 25, 100, 22] },
  "berovice-9": { tall: [6, 0, 85], wide: [3, 20, 85], card: [5, 25, 100, 22] },
  karlstejn: { tall: [14, 0, 85], wide: [14, 0, 85], card: [14, 25, 100, 22] },
  konopiste: { tall: [8, -75, 120], wide: [7, -45, 120], card: [9, 25, 100, 22] },
  "konopiste-radecky": { tall: [10, -45, 85], wide: [5, 150, 85], card: [6, 25, 100, 22] },
  "konopiste-9": { tall: [7, 20, 85], wide: [7, 75, 120], card: [4, 25, 100, 22] },
  loreta: { tall: [14, -20, 85], wide: [2, 0, 85], card: [9, 25, 100, 22] },
  panorama: { tall: [4, 20, 120], wide: [12, -45, 85], card: [18, 25, 100, 22] },
  oaks: { tall: [2, 150, 120], wide: [2, 150, 85], card: [18, 25, 100, 22] },
  usti: { tall: [4, -110, 85], wide: [4, 0, 85], card: [18, 25, 100, 22] },
  carnoustie: { tall: [3, -110, 85], wide: [16, -110, 85], card: [18, 16, 125, 20] },
  "st-andrews": { tall: [11, 20, 85], wide: [11, 20, 85], card: [11, -19, 125, 20] },
  newcastle: { tall: [2, -110, 85], wide: [2, -110, 85], card: [9, 25, 100, 22] },
  kinsale: { tall: [15, -75, 120], wide: [4, -20, 120], card: [12, 41, 145, 20] },
  ballybunion: { tall: [11, 110, 120], wide: [7, 20, 120], card: [11, -28, 125, 20] },
  sotogrande: { tall: [10, -20, 85], wide: [2, -20, 85], card: [4, 25, 100, 22] },
  "te-awanga": { tall: [1, 20, 85], wide: [15, 0, 85], card: [15, 20, 135, 20] },
  "matauri-bay": { tall: [4, -20, 85], wide: [16, 20, 85], card: [7, -81, 125, 19] },
  bandon: { tall: [6, 45, 120], wide: [6, 45, 120], card: [16, -41, 125, 20] },
  pariz: { tall: [16, 0, 85], wide: [15, 150, 120], card: [15, 9, 125, 22] },
  "skalni-mesto": { tall: [9, 75, 85], wide: [7, 0, 85], card: [2, 25, 100, 22] },
  rybniky: { tall: [9, -110, 85], wide: [7, 45, 120], card: [3, 25, 100, 22] },
  vinice: { tall: [3, 30, 90], wide: [3, 25, 100], card: [3, 25, 100, 22] },
  "krkonose-v-zime": { tall: [6, -20, 85], wide: [9, -20, 85], card: [1, 25, 100, 22] },
  halda: { tall: [7, -20, 85], wide: [6, 0, 120], card: [3, 25, 100, 22] },
  "hradni-prikop": { tall: [9, 0, 85], wide: [4, 75, 85], card: [4, 25, 100, 22] },
  sopka: { tall: [4, -45, 120], wide: [8, 0, 170, 20], card: [4, -45, 120] },
  "nebeske-ostrovy": { tall: [9, -20, 85], wide: [6, 0, 170, 20], card: [9, 0, 120] },
};

/** What the picture on a card is called among the cuts. */
export type Kind = Cut | "card";
/**
 * The lens of each cut. The name of the game and the cards lie over the picture behind them, so the green is a little above its middle. On a phone
 * a card shows only the middle of its picture, there the green has to be right in it.
 */
const LENS: Record<Kind, Omit<Lens, "aspect"> & { pitch: number }> = {
  tall: { fov: 60, x: 0.5, y: 0.42, pitch: 16 },
  low: { fov: 56, x: 0.5, y: 0.46, pitch: 14 },
  wide: { fov: 56, x: 0.5, y: 0.45, pitch: 14 },
  card: { fov: 50, x: 0.5, y: 0.46, pitch: 22 },
};

/** The lens of a cut with a page of this size, and how steeply the camera looks down in it if nothing else is said. */
export function lensOf(kind: Kind, [width, height]: readonly [number, number]): { lens: Lens; pitch: number } {
  const { pitch, ...lens } = LENS[kind];
  return { lens: { ...lens, aspect: width / height }, pitch };
}

/** Where the camera stands for a picture of a course, and its lens. */
export function viewFor(course: string, kind: Kind, page: readonly [number, number]): { hole: number; stand: Stand; lens: Lens } {
  const views = ALBUM[course];
  if (!views) throw new Error(`There is no view of ${course} in src/scene/album.ts`);
  const { lens, pitch: usual } = lensOf(kind, page);
  const [hole, turn, dist, pitch = usual] = views[kind === "low" ? "wide" : kind];
  return { hole, stand: { turn, dist, pitch }, lens };
}
