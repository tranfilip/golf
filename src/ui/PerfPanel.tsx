"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { watcher, type Turn } from "@/lib/watcher";

/** A stall is a turn of the display that comes this many milliseconds after the one before. */
const STALL = 50;
/** Seconds that the graph shows, that count for the pictures a second, and for the slowest ones among them. */
const SHOWN = { graph: 6, rate: 2, low: 10 };
/** Milliseconds between two looks at the numbers. More often would itself be what slows the game down. */
const EVERY = 250;
/** Size of the graph on the page, and the milliseconds at its upper end. */
const GRAPH = { width: 232, height: 60, top: 66 };

type Picture = { at: number; gap: number; full: boolean };

const box: CSSProperties = {
  position: "fixed", zIndex: 50, left: "var(--left)", top: "calc(var(--top) + 78px)", padding: "8px 10px", borderRadius: 10, background: "rgb(23 50 44 / 0.88)", color: "#fff",
  font: "500 12px/1.35 ui-monospace, Menlo, Consolas, monospace", whiteSpace: "pre", cursor: "pointer", willChange: "transform", userSelect: "none", WebkitUserSelect: "none",
};
const number = (v: number, digits = 0) => (Number.isFinite(v) ? v.toLocaleString("cs", { minimumFractionDigits: digits, maximumFractionDigits: digits }) : "–");
const mean = (list: number[]) => list.reduce((sum, v) => sum + v, 0) / list.length;

/** For comparing browsers and devices: pictures a second, how even they are and how much there is in them. A tap starts counting anew. */
export function PerfPanel() {
  const text = useRef<HTMLDivElement>(null);
  const graph = useRef<HTMLCanvasElement>(null);
  const reset = useRef(() => {});
  useEffect(() => {
    let pictures: Picture[] = [];
    let works: number[] = [];
    let turns: number[] = [];
    let last: Turn | null = null;
    let painted = -1;
    let stalls = 0;
    let longest = 0;
    let shown = 0;
    reset.current = () => {
      pictures = [];
      works = [];
      stalls = longest = 0;
    };
    const pen = graph.current!.getContext("2d")!;
    const sharp = Math.min(2, window.devicePixelRatio || 1);
    graph.current!.width = GRAPH.width * sharp;
    graph.current!.height = GRAPH.height * sharp;
    pen.scale(sharp, sharp);

    const write = (now: Turn) => {
      const from = now.at - SHOWN.low * 1000;
      pictures = pictures.filter((p) => p.at > from);
      const latest = pictures.filter((p) => p.at > now.at - SHOWN.rate * 1000);
      const slow = pictures.filter((p) => p.full).map((p) => p.gap).sort((a, b) => b - a);
      const low = slow.slice(0, Math.max(1, Math.round(slow.length / 100)));
      const turn = turns.sort((a, b) => a - b)[turns.length >> 1];
      const calm = latest.length > 0 && !latest[latest.length - 1].full;
      text.current!.textContent = [
        `FPS ${number(1000 / mean(latest.map((p) => p.gap))).padStart(3)}  1% low ${number(low.length ? 1000 / mean(low) : NaN).padStart(3)}`,
        `takt prohlížeče ${number(1000 / turn)} Hz${calm ? ", klid: poloviční tempo" : ""}`,
        `záseky > ${STALL} ms: ${stalls}, nejdelší ${number(longest)} ms`,
        `rozlišení ${number(now.scale * 100)} %, ${number(now.dots, 2)} z DPR ${number(window.devicePixelRatio, 2)}`,
        `canvas ${now.size[0]} × ${now.size[1]}`,
        `kvalita ${now.level}, JS ${number(mean(works), 1)} ms`,
        `draw cally ${number(now.calls)}, ▲ ${number(now.triangles)}`,
      ].join("\n");
      works = [];
      turns = [];

      const { width, height, top } = GRAPH;
      const y = (ms: number) => height - (Math.min(ms, top) / top) * height;
      pen.clearRect(0, 0, width, height);
      pen.fillStyle = "rgb(255 255 255 / 0.25)";
      for (const ms of [1000 / 60, 1000 / 30, STALL]) pen.fillRect(0, y(ms), width, 1);
      for (const { at, gap, full } of pictures) {
        const x = width - ((now.at - at) / (SHOWN.graph * 1000)) * width;
        if (x < 0) continue;
        pen.fillStyle = gap > STALL ? "#ff6a4d" : !full ? "rgb(255 255 255 / 0.45)" : gap > 25 ? "#ffc629" : "#8fd96b";
        const wide = Math.max(1, (gap / (SHOWN.graph * 1000)) * width - 0.25);
        pen.fillRect(x - wide, y(gap), wide, height - y(gap));
      }
    };

    watcher.turn = (now) => {
      const before = last;
      last = now;
      if (now.first || !before) {
        if (now.painted) painted = now.at;
        return;
      }
      const gap = now.at - before.at;
      turns.push(gap);
      longest = Math.max(longest, gap);
      if (gap > STALL) stalls++;
      if (now.painted) {
        if (painted >= 0) pictures.push({ at: now.at, gap: now.at - painted, full: now.full });
        works.push(now.work);
        painted = now.at;
        if (now.at - shown < EVERY && now.at >= shown) return;
        shown = now.at;
        write(now);
      }
    };
    // A hidden page has no pictures, and that is no stall.
    const away = () => void (last = null);
    document.addEventListener("visibilitychange", away);
    return () => {
      watcher.turn = null;
      document.removeEventListener("visibilitychange", away);
    };
  }, []);
  return (
    <div style={box} onClick={() => reset.current()} aria-hidden="true">
      <div ref={text}>{"FPS –"}</div>
      <canvas ref={graph} style={{ display: "block", width: GRAPH.width, height: GRAPH.height, marginTop: 5 }} />
    </div>
  );
}
