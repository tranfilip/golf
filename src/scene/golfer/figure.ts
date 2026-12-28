/** The two people the game knows: how large every part of them is. Bones have no hierarchy, the pose sets them all. */
import type { Body } from "@/game/outfit";
import { HEADS } from "../clubheads";

export const BONES = [
  "hips", "chest", "head", "armL", "armR", "foreL", "foreR", "handL", "handR", "thighL", "thighR", "shinL", "shinR", "footL", "footR",
  "hemL", "hemR", "grip", "shaft", "hosel", ...HEADS, "eyes", "browL", "browR", "smile", "laugh", "frown",
] as const;
export type BoneName = (typeof BONES)[number];
export const B = Object.fromEntries(BONES.map((n, i) => [n, i])) as Record<BoneName, number>;

/** Lengths of the bones. `head` is how much larger than life the head is, everything on it follows. */
export type Size = { shoulder: number; chest: number; neck: number; upper: number; lower: number; hip: number; thigh: number; shin: number; ankle: number; head: number };
export const SIZES: Record<Body, Size> = {
  man: { shoulder: 0.205, chest: 0.4, neck: 0.465, upper: 0.27, lower: 0.27, hip: 0.1, thigh: 0.29, shin: 0.28, ankle: 0.075, head: 1.2 },
  woman: { shoulder: 0.176, chest: 0.385, neck: 0.45, upper: 0.264, lower: 0.264, hip: 0.096, thigh: 0.295, shin: 0.28, ankle: 0.075, head: 1.15 },
};

/** Where the legs begin, below the middle of the hips. */
export const HIP_DROP = 0.02;
/** From the end of the forearm to the middle of the fist. */
export const WRIST = 0.03;
/** How far the hand that holds a club on its own is above the middle of the grip, so that no end of it sticks out behind the wrist. */
export const TOP = 0.085;
