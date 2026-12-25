/** Makes everything that is the same on every hole. The worker does that first of all, while the course is still being loaded. */
import { CAPPED, type Outfit } from "@/game/outfit";
import type { OnStep } from "@/game/packing";
import { TREE_SIZE, type LookName } from "@/game/woods";
import { woodModels } from "./bag";
import { cartModels } from "./cartmodel";
import { coverModel, coverShade } from "./covermodels";
import { skin } from "./golfball";
import { dressed } from "./golfer/body";
import { noises } from "./grain";
import { emptyShelf, mapFromShelf, type Stock } from "./packed";
import { LEVELS, modelOf } from "./treemodels";

export function makeStock(outfit: Outfit, part: "crew" | "trees", step: OnStep = () => {}): Stock {
  if (part === "trees") {
    const looks = Object.keys(TREE_SIZE) as LookName[];
    looks.forEach((look, i) => {
      for (const level of LEVELS) modelOf(look, level);
      step((i + 1) / looks.length);
    });
    return emptyShelf();
  }
  mapFromShelf("noises", noises);
  step(0.5);
  mapFromShelf("ball", skin);
  dressed(outfit);
  cartModels(outfit);
  woodModels();
  coverShade();
  for (const club of CAPPED) for (const close of [true, false]) coverModel(outfit.covers[club], close);
  return emptyShelf();
}
