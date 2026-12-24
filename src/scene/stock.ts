/** Makes everything that is the same on every hole. The worker does that first of all, while the course is still being loaded. */
import { TREE_SIZE, type LookName } from "@/game/woods";
import { cartModels } from "./cartmodel";
import { skin } from "./golfball";
import { golferGeometry } from "./golfer/body";
import { noises } from "./grain";
import { emptyShelf, fromShelf, mapFromShelf, type Stock } from "./packed";
import { LEVELS, modelOf } from "./treemodels";

export function makeStock(): Stock {
  mapFromShelf("noises", noises);
  mapFromShelf("ball", skin);
  fromShelf("golfer", golferGeometry);
  cartModels();
  for (const look of Object.keys(TREE_SIZE) as LookName[]) for (const level of LEVELS) modelOf(look, level);
  return emptyShelf();
}
