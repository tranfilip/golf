/**
 * More than the finest level of detail, only for the pictures of the courses. A picture is taken once and may take as long as it likes: the
 * finest trees up to the horizon, blades of grass far up the fairway, and shadows of all trees around the hole.
 * It has to come before everything else of the scene, whatever is made there asks how much of it there can be at most.
 */
import { DETAIL } from "./quality";

Object.assign(DETAIL.high, {
  reach: [600, 1500, 3000], tufts: [150, 230], flora: [170, 260], blades: [46, 22, 120], stalks: [9, 30, 180], flocks: 2,
  shadow: { size: 8192, around: 130, trees: 400, soft: 3.4 },
} satisfies Partial<typeof DETAIL.high>);
