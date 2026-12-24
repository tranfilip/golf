/** Makes everything that is the same on every hole. The worker does that first of all, while the course is still being loaded. */
import type { OnStep } from "@/game/packing";
import { TREE_SIZE, type LookName } from "@/game/woods";
import { cartModels } from "./cartmodel";
import { skin } from "./golfball";
import { golferGeometry } from "./golfer/body";
import { noises } from "./grain";
import { emptyShelf, fromShelf, mapFromShelf, type Stock } from "./packed";
import { LEVELS, modelOf } from "./treemodels";

export function makeStock(step: OnStep = () => {}): Stock {
  mapFromShelf("noises", noises);
  step(0.1);
  mapFromShelf("ball", skin);
  fromShelf("golfer", golferGeometry);
  cartModels();
  step(0.2);
  const looks = Object.keys(TREE_SIZE) as LookName[];
  looks.forEach((look, i) => {
    for (const level of LEVELS) modelOf(look, level);
    step(0.2 + (0.8 * (i + 1)) / looks.length);
  });
  return emptyShelf();
}
