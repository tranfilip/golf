import { create } from "zustand";
import { CLASSIC, type Keys, type Outfit } from "@/game/outfit";
import { loadOutfit, saveOutfit } from "./storage";

type Store = {
  /** What the golfer wears in the game and on the home page. */
  outfit: Outfit;
  /** What the player has earned, it opens the things that are locked. So far nothing is, see `Lock`. */
  earned: Keys;
  ready: boolean;
  init(): void;
  wear(outfit: Outfit): void;
};

export const useWardrobe = create<Store>((set, get) => ({
  outfit: CLASSIC,
  earned: new Set(),
  ready: false,
  init() {
    if (!get().ready) set({ outfit: loadOutfit(get().earned), ready: true });
  },
  wear(outfit) {
    set({ outfit });
    saveOutfit(outfit);
  },
}));
