/** Model of the golfer: rounded parts, each tied to one bone. What it is made of follows from the outfit. */
import * as THREE from "three";
import { CLASSIC, type Outfit } from "@/game/outfit";
import { C } from "@/game/palette";
import { HEADS, headParts, hoselParts } from "../clubheads";
import { fromShelf } from "../packed";
import { buildRig, gather, keeper, tube, turned, type Part } from "../shapes";
import { armParts, legParts, shoeParts, topParts } from "./clothes";
import { B } from "./figure";
import { faceParts, hairParts, hatParts, skullParts } from "./heads";

/** Clubs point down along −y from the hands. The toe looks to +z, the face to +x. */
function clubs(): Part[] {
  return [
    { geo: turned([[0, -0.15], [0.0125, -0.15], [0.0135, -0.05], [0.0165, 0.09], [0.0185, 0.1], [0.0185, 0.113], [0.012, 0.12], [0, 0.12]], 14), color: C.ink, finish: "rubber", bone: B.grip },
    { geo: tube(0.0192, 0.0192, 0.012, 12), color: C.red, at: [0, 0.103, 0], bone: B.grip },
    { geo: tube(0.0145, 0.0138, 0.01, 12), color: C.red, at: [0, -0.146, 0], bone: B.grip },
    // One metre long, stretched to the length of each club.
    { geo: tube(0.0095, 0.0078, 1, 8), color: C.metal, at: [0, -0.5, 0], bone: B.shaft },
    ...hoselParts().map((p) => ({ ...p, bone: B.hosel })),
    ...HEADS.flatMap((h) => headParts[h]().map((p) => ({ ...p, bone: B[h] }))),
  ];
}

/** Changing one thing leaves the others as they are, so in the wardrobe only that one is made anew. */
const kept = keeper();

/** One geometry of the whole golfer, drawn at once. */
export function golferGeometry(o: Outfit = CLASSIC): THREE.BufferGeometry {
  const { body, skin, hair, head, top, bottom, shoes, glove } = o;
  return gather([
    kept("top", [body, top], () => buildRig(topParts(o))),
    // The eyes and all of the head are drawn at the usual size, only their bones know how large they are to be.
    kept("skull", [body, skin], () => buildRig(skullParts(o))),
    kept("face", [body, skin, hair.dye], () => buildRig(faceParts(o))),
    kept("hair", [body, hair, head.id], () => buildRig(hairParts(o))),
    ...(head.id === "none" ? [] : [kept("hat", [head], () => buildRig(hatParts(o)))]),
    kept("arms", [body, skin, top, glove], () => buildRig(armParts(o))),
    kept("legs", [body, skin, bottom, top.id], () => buildRig(legParts(o))),
    kept("shoes", [body, shoes], () => buildRig(shoeParts(o))),
    kept("clubs", 0, () => buildRig(clubs(), true)),
  ]);
}

/** The golfer in an outfit, ready to be drawn. */
export const dressed = (o: Outfit): THREE.BufferGeometry => {
  const { bag: _, cart: __, covers: ___, ball: ____, ...worn } = o;
  return fromShelf("golfer", () => golferGeometry(o), JSON.stringify(worn));
};
