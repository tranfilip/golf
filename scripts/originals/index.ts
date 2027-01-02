/** The series Golfingers Originals in the order of the home screen. */
import type { CourseData } from "../../src/game/course/types.ts";
import { castle } from "./castle.ts";
import { heap } from "./heap.ts";
import { ponds } from "./ponds.ts";
import { rocks } from "./rocks.ts";
import { sky } from "./sky.ts";
import { vines } from "./vines.ts";
import { volcano } from "./volcano.ts";
import { winter } from "./winter.ts";

export const ORIGINALS: readonly (() => CourseData)[] = [rocks, ponds, vines, winter, heap, castle, volcano, sky];
