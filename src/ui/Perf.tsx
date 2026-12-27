"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { wantsPanel } from "@/lib/watcher";

const PerfPanel = dynamic(() => import("./PerfPanel").then((m) => m.PerfPanel), { ssr: false });

/** Shows how fast the game runs, only with ?perf in the address. Nobody else even loads the panel. */
export function Perf() {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(wantsPanel()), []);
  return on && <PerfPanel />;
}
