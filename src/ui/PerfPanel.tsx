"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { live, nowSeconds } from "@/game/live";
import { useGame, type Phase } from "@/game/store";
import { useTutorial } from "@/game/tutorial";
import { BEAT, Stalls, type Stall } from "@/lib/stalls";
import { watcher, type Job, type Tap, type Turn } from "@/lib/watcher";
import type { Why } from "@/scene/pace";

/** A stall is a turn of the display that comes this many milliseconds after the one before. */
const STALL = 50;
/** Seconds that the graph shows, that count for the pictures a second, and for the slowest ones among them. */
const SHOWN = { graph: 6, rate: 2, low: 10 };
/** Milliseconds between two drawings of the graph, and between two looks at the numbers. More often would itself be what slows the game down. */
const EVERY = { graph: 100, text: 400 };
/** Milliseconds after a tap on a bar in which the longest picture is looked for. */
const TAPPED = 500;
/** Size of the graph on the page, and the milliseconds at its upper end. */
const GRAPH = { width: 268, height: 60, top: 66 };
const LINES = 12;
const LINE = 16;
/** The log of the stalls below that is written a little smaller, so that all of a stall fits into a line. */
const LOG = { size: 11, line: 14 };
const heightWith = (lines: number) => LINES * LINE + GRAPH.height + 5 + (lines && lines * LOG.line + 6);
/** Pictures that are remembered: ten seconds of the fastest display. */
const KEPT = 2400;

// Nothing of it reaches beyond it, so the page around it has nothing to work out again, even when a stall is added.
const box: CSSProperties = {
  position: "fixed", zIndex: 50, left: "var(--left)", top: "calc(var(--top) + 78px)", width: GRAPH.width, height: heightWith(0), padding: "8px 10px", boxSizing: "content-box",
  borderRadius: 10, background: "rgb(23 50 44 / 0.88)", color: "#fff", font: `500 12px/${LINE}px ui-monospace, Menlo, Consolas, monospace`, whiteSpace: "pre",
  // A tap on the log goes to the game below it. It would be easy to hit with a needle running, and then all of it would be gone.
  pointerEvents: "none",
  contain: "strict", willChange: "transform", userSelect: "none", WebkitUserSelect: "none",
};
const number = (v: number, digits = 0) => (Number.isFinite(v) ? v.toLocaleString("cs", { minimumFractionDigits: digits, maximumFractionDigits: digits }) : "–");
const million = (pixels: number) => number(pixels / 1e6, 1);

const REASONS: Record<Why, (time: string) => string> = {
  known: () => "stačilo to tak minule",
  late: (time) => `snímek trval ${time} ms`,
  useless: () => "méně pixelů nepomohlo",
  room: () => "čip má rezervu",
};

/** Seconds after the ball has come down that still belong to that. */
const DOWN = 0.4;
const PHASES: Record<Phase, string> = {
  loading: "načítání", intro: "úvod", travel: "cesta", aim: "míření", line: "bar", locked: "bar", power: "bar", tap: "švih", swing: "švih", flight: "let",
  pause: "po ráně", holed: "v jamce", leave: "odchod", done: "konec",
};
/** The moment when the ball of this stroke has come down, null while it is in the air. */
let down: number | null = null;
/** What is being played right now. */
function playing(): string {
  const { phase } = useGame.getState();
  const { sim } = live;
  if (phase !== "flight" || !sim?.landed) down = null;
  else down ??= nowSeconds();
  const now = phase !== "flight" || !sim ? PHASES[phase] : sim.landed && nowSeconds() - down! < DOWN ? "dopad" : sim.rolling ? "kutálení" : "let";
  return useTutorial.getState().step ? `tutoriál/${now}` : now;
}

const JOBS: Record<Job, string> = { tap: "klik na bar", tutorial: "začátek tutoriálu", ahead: "příští jamka na čip", sound: "zapnutí zvuku" };
/** The toolbar that Vercel puts into every preview. It looks through the page in the background, on the same thread as the game. */
const toolbar = () => !!document.querySelector("vercel-live-feedback, script[src*='vercel.live']");
/** Two or three lines about a stall. */
function told({ at, long, from, to, game, drawing, others, waiting, made, resized, jobs }: Stall, now: number): string[] {
  const { shaders, maps, shapes } = made;
  const extra = [
    shaders > 0 && `nové shadery ${shaders}`, maps > 0 && `textury ${maps}`, shapes > 0 && `modely ${shapes}`, resized && "nové plátno",
    ...jobs.filter(([, time]) => time >= 1).map(([job, time]) => `${JOBS[job]} ${number(time)}`),
  ].filter(Boolean);
  return [
    `${number(long)} ms ${from === to ? from : `${from} → ${to}`}, před ${number((now - at) / 1000)} s`,
    `  JS ${number(game)}, kreslení ${number(drawing)}, jiné ${number(others)}, GPU ${number(waiting)}`,
    ...(extra.length ? [`  ${extra.join(", ")}`] : []),
  ];
}

/** For comparing browsers and devices: pictures a second, how even they are and how much there is in them. A tap starts counting anew. */
export function PerfPanel() {
  const frame = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const graph = useRef<HTMLCanvasElement>(null);
  const reset = useRef(() => {});
  useEffect(() => {
    // One place after the other is written over again and again. Nothing piles up that somebody would have to clean up during a shot.
    const at = new Float64Array(KEPT);
    const gaps = new Float32Array(KEPT);
    const works = new Float32Array(KEPT);
    const sorted = new Float32Array(KEPT);
    let n = 0;
    let turns = 0;
    let turned = 0;
    let last: Turn | null = null;
    let painted = -1;
    let stalls = 0;
    let longest = 0;
    let since = 0;
    let drawn = 0;
    let written = 0;
    let due = false;
    /** The last tap on a bar, and the longest picture after it. */
    let tap: (Tap & { most: number }) | null = null;
    const parts = new Stalls();
    let lines = 0;
    reset.current = () => {
      stalls = longest = parts.list.length = 0;
      since = n;
    };
    const pen = graph.current!.getContext("2d")!;
    const sharp = Math.min(2, window.devicePixelRatio || 1);
    graph.current!.width = GRAPH.width * sharp;
    graph.current!.height = GRAPH.height * sharp;
    pen.scale(sharp, sharp);

    const write = (now: Turn) => {
      let [slow, late, sum, work, count] = [0, 0, 0, 0, 0];
      for (let i = n - 1; i >= Math.max(since, n - KEPT); i--) {
        const k = i % KEPT;
        const old = now.at - at[k];
        if (old > SHOWN.low * 1000) break;
        sorted[slow++] = gaps[k];
        if (old > SHOWN.rate * 1000) continue;
        sum += gaps[k];
        work += works[k];
        count++;
      }
      const slowest = sorted.subarray(0, slow).sort();
      const few = Math.max(1, Math.round(slow / 100));
      for (let i = 0; i < few && slow; i++) late += slowest[slow - 1 - i] / few;
      const { change, scale, size } = now;
      const share = (v: number) => number(v * 100);
      const whole = (size[0] * size[1]) / scale ** 2;
      text.current!.textContent = [
        `FPS ${number((1000 * count) / sum).padStart(3)}  1% low ${number(1000 / late).padStart(3)}`,
        `takt prohlížeče ${number(turned / turns ? 1000 / (turned / turns) : NaN)} Hz`,
        `záseky > ${STALL} ms: ${stalls}, nejdelší ${number(longest)} ms`,
        `klik na bar: ${tap ? `jezdec stojí za ${number(tap.late)} ms` : "–"}`,
        tap ? `  po dotyku +${tap.more} sn., pak ≤ ${number(tap.most)} ms` : "",
        `rozlišení ${share(scale)} %, ${number(now.dots, 2)} z DPR ${number(window.devicePixelRatio, 2)}`,
        `canvas ${size[0]} × ${size[1]}`,
        `rozpočet pixelů ${Number.isFinite(now.limit) ? `${million(now.limit)} z ${million(whole)} Mpx` : `celých ${million(whole)} Mpx`}`,
        change ? `změna ${share(change.from)} → ${share(change.to)} % před ${number(Math.max(0, now.at / 1000 - change.at))} s:` : "změna rozlišení: žádná",
        change ? `  ${REASONS[change.why](number(change.time, 1))}` : "",
        `kvalita ${now.level}, JS ${number(work / count, 1)} ms`,
        `draw cally ${number(now.calls)}, ▲ ${number(now.triangles)}`,
      ].join("\n");
      turns = turned = 0;
      const all = parts.list.flatMap((stall) => told(stall, now.at));
      if (all.length && toolbar()) all.push("(běží i lišta Vercelu)");
      if (all.length || lines) log.current!.textContent = all.join("\n");
      if (all.length !== lines) frame.current!.style.height = `${heightWith((lines = all.length))}px`;
    };

    const draw = (now: Turn) => {
      const { width, height, top } = GRAPH;
      const y = (ms: number) => height - (Math.min(ms, top) / top) * height;
      pen.clearRect(0, 0, width, height);
      pen.fillStyle = "rgb(255 255 255 / 0.25)";
      for (const ms of [1000 / 60, 1000 / 30, STALL]) pen.fillRect(0, y(ms), width, 1);
      for (let i = n - 1; i >= Math.max(0, n - KEPT); i--) {
        const gap = gaps[i % KEPT];
        const x = width - ((now.at - at[i % KEPT]) / (SHOWN.graph * 1000)) * width;
        if (x < 0) break;
        pen.fillStyle = gap > STALL ? "#ff6a4d" : gap > 25 ? "#ffc629" : "#8fd96b";
        const wide = Math.max(1, (gap / (SHOWN.graph * 1000)) * width - 0.25);
        pen.fillRect(x - wide, y(gap), wide, height - y(gap));
      }
    };

    watcher.tap = (now) => void (tap = { ...now, most: 0 });
    watcher.did = (job, time) => parts.did(job, time);
    const clock = setInterval(() => parts.beat(performance.now()), BEAT);
    watcher.turn = (now) => {
      parts.turn(now, playing(), STALL);
      const before = last;
      last = now;
      if (now.first || !before) {
        if (now.painted) painted = now.at;
        return;
      }
      const gap = now.at - before.at;
      turned += gap;
      turns++;
      longest = Math.max(longest, gap);
      if (gap > STALL) stalls++;
      if (!now.painted) return;
      if (painted >= 0) {
        const k = n++ % KEPT;
        at[k] = now.at;
        gaps[k] = now.at - painted;
        works[k] = now.work;
        if (tap && now.at >= tap.at && now.at - tap.at < TAPPED) tap.most = Math.max(tap.most, gaps[k]);
      }
      painted = now.at;
      if (due || (now.at - drawn < EVERY.graph && now.at >= drawn)) return;
      // After this picture has gone out and not as a part of it.
      due = true;
      drawn = now.at;
      setTimeout(() => {
        due = false;
        if (!text.current) return;
        draw(now);
        if (now.at - written < EVERY.text && now.at >= written) return;
        written = now.at;
        write(now);
      });
    };
    // A hidden page has no pictures, and that is no stall.
    const away = () => {
      last = null;
      parts.skip();
    };
    document.addEventListener("visibilitychange", away);
    return () => {
      watcher.turn = watcher.tap = watcher.did = null;
      clearInterval(clock);
      document.removeEventListener("visibilitychange", away);
    };
  }, []);
  return (
    <div ref={frame} style={box} aria-hidden="true">
      <div style={{ cursor: "pointer", pointerEvents: "auto" }} onClick={() => reset.current()}>
        <div ref={text} style={{ height: LINES * LINE, contain: "strict" }}>{"FPS –"}</div>
        <canvas ref={graph} style={{ display: "block", width: GRAPH.width, height: GRAPH.height, marginTop: 5, willChange: "transform" }} />
      </div>
      <div ref={log} style={{ marginTop: 6, fontSize: LOG.size, lineHeight: `${LOG.line}px` }} />
    </div>
  );
}
