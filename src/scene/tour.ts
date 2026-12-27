/**
 * The places from which a hole is looked at behind the loading screen and behind the curtain. All that is sent along with a
 * picture depends on where the camera is: which trees, tufts and blades there are and how fine each of them is. So the
 * camera flies along the whole hole once before anybody sees it, and stops at the cart and at the cup, see warmup.ts.
 */
import { clamp, dist, lineLength, pointOnLine } from "@/game/geom";
import type { CartState } from "@/game/trip";
import type { HoleWorld } from "@/game/world";
import { overviewPose } from "./pose";
import { eyeOf } from "./sight";

type Place = { x: number; y: number; z: number };
/** Where the camera stands and what it looks at. */
export type Stop = { from: Place; to: Place };

/** Metres from one stop on the way to the next, and the most of them. */
const [EVERY, MOST] = [35, 14];
/** Metres that the camera looks ahead, how far behind it stands, and how high. */
const VIEW = { ahead: 40, behind: 8, high: 3.2 };

export function tourOf(world: HoleWorld, cart: CartState, aspect: number): Stop[] {
  const { line, pin } = world.hole;
  const at = (x: number, y: number, up: number): Place => ({ x, y, z: world.height(x, y) + up });
  const long = lineLength(line);
  const many = clamp(Math.ceil(long / EVERY), 1, MOST);
  const above = overviewPose(world, aspect);
  const stops: Stop[] = [{ from: eyeOf({ x: 0, y: 0, z: 0 }, above), to: { x: above.x, y: above.y, z: above.z } }];
  for (let i = 0; i <= many; i++) {
    const [x, y] = pointOnLine(line, (long * i) / many);
    // From the last one it looks back.
    const [tx, ty] = i < many ? pointOnLine(line, Math.min(long, (long * i) / many + VIEW.ahead)) : pointOnLine(line, Math.max(0, long - VIEW.ahead));
    const far = dist([x, y], [tx, ty]) || 1;
    stops.push({ from: at(x - ((tx - x) / far) * VIEW.behind, y - ((ty - y) / far) * VIEW.behind, VIEW.high), to: at(tx, ty, 1) });
  }
  // Around the cart, its lamps, its wheels and its bag, and whoever stands next to it.
  for (const turn of [0.5, Math.PI + 0.5])
    stops.push({ from: at(cart.x + Math.cos(cart.yaw + turn) * 5, cart.y + Math.sin(cart.yaw + turn) * 5, 2), to: at(cart.x, cart.y, 0.8) });
  stops.push({ from: at(pin[0] - 2, pin[1] - 1.5, 1.6), to: at(pin[0], pin[1], 0) });
  return stops;
}
