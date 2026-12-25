"use client";

import { useEffect, useState } from "react";
import { dist, type Vec2 } from "@/game/geom";
import { live } from "@/game/live";
import type { BallSim } from "@/game/physics";
import { cupPutt, PUTT_PAST } from "@/game/reach";
import { useGame } from "@/game/store";
import { reading } from "./Meter";

type Putt = { power: number; mark: number; from: Vec2; pin: Vec2; reaches: boolean; sim: BallSim };

const metres = (v: number) => `${v.toFixed(2).replace(".", ",")} m`;
const percent = (v: number) => (Number.isFinite(v) ? `${(v * 100).toFixed(1).replace(".", ",")} %` : "mimo dosah");

/** Only while developing and with ?debug in the address: what the gauge has recorded of the last putt and how far the ball has really rolled. */
export function PuttDebug() {
  const [last, setLast] = useState<Putt | null>(null);
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("debug")) return;
    let running: Putt | null = null;
    return useGame.subscribe(({ phase, club, auto, mark, world }, old) => {
      if (phase === old.phase) return;
      if (phase === "flight" && club === "putter" && !auto && world && live.sim) {
        const from: Vec2 = [live.sim.x, live.sim.y];
        const { pin } = world.hole;
        running = { power: reading.power, mark, from, pin, reaches: cupPutt(world, from).metres >= dist(from, pin), sim: live.sim };
      } else if (phase === "pause" && running) {
        setLast(running);
        running = null;
      }
    });
  }, []);
  if (!last) return null;
  const { power, mark, from, pin, reaches, sim } = last;
  const far = dist(from, pin);
  const [c, s] = [(pin[0] - from[0]) / far, (pin[1] - from[1]) / far];
  const [dx, dy] = [sim.x - pin[0], sim.y - pin[1]];
  const past = dx * c + dy * s;
  const lines = [
    `Jezdec ${percent(power)} (značka ${percent(mark)})`,
    `K jamce ${metres(far)}`,
    `Cíl při 100 % ${reaches ? metres(far + PUTT_PAST) : "mimo dosah"}`,
    sim.captured ? `Skutečně ${metres(far)}, v jamce` : `Skutečně ${metres(dist(from, [sim.x, sim.y]))}`,
    ...(sim.captured ? [] : [`${metres(Math.abs(past))} ${past < 0 ? "před jamkou" : "za jamkou"}, ${metres(Math.abs(dy * c - dx * s))} stranou`]),
  ];
  return <pre className="putt-debug">{lines.join("\n")}</pre>;
}
