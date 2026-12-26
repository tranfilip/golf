/** What a ball, a foot or a tyre meets at a place, told apart as far as one can hear it. Nothing here has a say in how the ball moves. */
import { Surf, type SurfId } from "./surface.ts";
import type { HoleWorld } from "./world.ts";

export type Footing = "lawn" | "green" | "rough" | "sand" | "hard" | "gravel" | "dirt" | "wood" | "ice" | "snow" | "water";

const SOFT: Partial<Record<SurfId, Footing>> = {
  [Surf.Tee]: "lawn", [Surf.Fairway]: "lawn", [Surf.Semi]: "lawn", [Surf.Fringe]: "green", [Surf.Green]: "green",
  [Surf.Bunker]: "sand", [Surf.Ice]: "ice", [Surf.Water]: "water",
};

/** @param snowy whether snow lies there right now. Nobody leaves it lying on greens and tees. */
export function footingAt(world: HoleWorld, x: number, y: number, snowy = false): Footing {
  const paved = world.onDeck(x, y) || world.surfaceAt(x, y) === Surf.Path ? world.pavingAt(x, y) : null;
  if (paved) return paved === "grass" ? "lawn" : paved;
  const surface = world.surfaceAt(x, y);
  const kind = SOFT[surface] ?? "rough";
  return (snowy || world.frozen) && (kind === "rough" || (kind === "lawn" && surface !== Surf.Tee)) ? "snow" : kind;
}
