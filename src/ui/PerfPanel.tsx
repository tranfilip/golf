"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { early } from "@/game/frames";
import { live, nowSeconds } from "@/game/live";
import { sound } from "@/game/sound";
import { useGame, type Phase } from "@/game/store";
import { useTutorial } from "@/game/tutorial";
import { fibers } from "@/lib/fibers";
import { Rhythm } from "@/lib/rhythm";
import { scalesHere, type Sweep } from "@/lib/scales";
import { Smooth } from "@/lib/smooth";
import { BEAT, Stalls, type Stall } from "@/lib/stalls";
import { VERSION, versionOnServer } from "@/lib/version";
import { timed, watcher, type Job, type LongFrame, type Tap, type Turn } from "@/lib/watcher";
import { chip } from "@/scene/chip";
import type { Why } from "@/scene/pace";
import { keptNow } from "@/scene/resident";
import { dotsHere, priceNow, SWITCHES, trial, turn as turnSwitch, type Switch } from "@/scene/trial";

/** A stall is a turn of the display that comes this many milliseconds after the one before. */
const STALL = 50;
/** Seconds that the graph shows, that count for the pictures a second, and for the slowest ones among them. */
const SHOWN = { graph: 6, rate: 2, low: 10 };
/** Milliseconds between two drawings of the graph, and between two looks at the numbers, never both after the same picture. More often would itself be what slows the game down. */
const EVERY = { graph: 500, text: 1000 };
/** Milliseconds after a tap on a bar in which the longest picture is looked for. */
const TAPPED = 500;
/** Size of the graph on the page, and the milliseconds at its upper end. */
const GRAPH = { width: 268, height: 60, top: 66 };
const LINES = 17;
const LINE = 16;
/** The log of the stalls below that is written a little smaller, so that all of a stall fits into a line. */
const LOG = { size: 11, line: 14 };
/** So many shaders that were made late are told by their names. */
const NAMED = 5;
/** What is counted on its own to tell how even the pictures are, and what belongs to it. */
const BEATS: Record<string, readonly string[]> = { míření: ["míření"], bar: ["bar"], let: ["švih", "let", "dopad"], kutálení: ["kutálení"] };
const beatOf = (phase: string) => Object.keys(BEATS).find((k) => BEATS[k].includes(phase.replace("tutoriál/", "")));
const TABLE = (2 * (1 + Object.keys(BEATS).length) + 1) * LOG.line + 9;
/** The button that opens the switches, and one of their rows: high enough for a finger. */
const ROW = 25;
const NAMES = Object.keys(SWITCHES) as Switch[];
const TOP = LINES * LINE + TABLE + GRAPH.height + 5 + ROW + 4;
const heightWith = (lines: number) => TOP + (lines && lines * LOG.line + 6);
/** With the switches open: the pictures a second, the pixels, all of the switches, and the button that measures them one after the other. A phone held sideways has to scroll. */
const OPEN = LINE + ROW + 4 + (NAMES.length + 3) * ROW + 6;
/** Pictures that are remembered: ten seconds of the fastest display. */
const KEPT = 2400;

// Nothing of it reaches beyond it, so the page around it has nothing to work out again, even when a stall is added.
const box: CSSProperties = {
  position: "fixed", zIndex: 50, left: "var(--left)", top: "calc(var(--top) + 78px)", width: GRAPH.width, height: heightWith(0), padding: "8px 10px", boxSizing: "content-box",
  borderRadius: 10, background: "rgb(23 50 44 / 0.88)", color: "#fff", font: `500 12px/${LINE}px ui-monospace, Menlo, Consolas, monospace`, whiteSpace: "pre",
  // A tap on the log goes to the game below it. It would be easy to hit with a needle running, and then all of it would be gone.
  pointerEvents: "none",
  maxHeight: "calc(100dvh - var(--top) - 100px)", overflow: "hidden auto", overscrollBehavior: "contain", scrollbarWidth: "none",
  contain: "strict", willChange: "transform", userSelect: "none", WebkitUserSelect: "none",
};
const number = (v: number, digits = 0) => (Number.isFinite(v) ? v.toLocaleString("cs", { minimumFractionDigits: digits, maximumFractionDigits: digits }) : "–");
const million = (pixels: number) => number(pixels / 1e6, 1);
const mega = (bytes: number) => number(bytes / 2 ** 20);
/** How much was in the memory of JavaScript before the browser has tidied up, and how much after it. */
const shrunk = ({ from, freed }: Sweep) => `${mega(from)} → ${mega(from - freed)} MB`;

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

const JOBS: Record<Job, string> = { tap: "klik na bar", tutorial: "začátek tutoriálu", ahead: "příští jamka na čip", sound: "zapnutí zvuku", worker: "zpráva z workeru", tones: "hotové zvuky", save: "uložení", panel: "tento přehled" };
/** A few names are enough, the picture right after the loading screen shows everything for the first time. */
const some = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(", ")} a další ${names.length - 3}` : names.join(", "));
/** What everybody else was doing has to take this long to be worth two lines. */
const WORTH = 5;
/** Which browser it is. Every version of Safari takes care of its memory in another way. */
function browserHere(): string {
  const { userAgent } = navigator;
  const [, name = "", version = ""] = /(Edg|CriOS|FxiOS|Firefox|Chrome)\/(\d+)/.exec(userAgent) ?? [];
  if (name) return `${{ Edg: "Edge", CriOS: "Chrome (iOS)", FxiOS: "Firefox (iOS)" }[name] ?? name} ${version}`;
  return `Safari ${/Version\/([\d.]+)/.exec(userAgent)?.[1] ?? "?"}`;
}
/** The toolbar that Vercel puts into every preview. It looks through the page in the background, on the same thread as the game. */
const toolbar = () => !!document.querySelector("vercel-live-feedback, script[src*='vercel.live']");
/** A few lines about a stall. */
function told({ at, long, from, to, game, drawing, others, waiting, made, resized, fresh, page, jobs, shares, changes, drawn, touched, sweep, frame }: Stall, now: number): string[] {
  const { shaders, maps, shapes } = made;
  const extra = [
    shaders > 0 && `nové shadery ${shaders}`, maps > 0 && `textury ${maps}`, shapes > 0 && `modely ${shapes}`, resized && "nové plátno",
    ...jobs.filter(([, time]) => time >= 1).map(([job, time]) => `${JOBS[job]} ${number(time)}`),
  ].filter(Boolean);
  return [
    `${number(long)} ms ${from === to ? from : `${from} → ${to}`}, před ${number((now - at) / 1000)} s`,
    `  JS ${number(game)}, kreslení ${number(drawing)}, jiné ${number(others)}, GPU ${number(waiting)}`,
    ...(others >= WORTH
      ? [
        `  React ${number(shares.react)}, události ${number(shares.events)}, zvuk ${number(shares.sounds)}, UI ${number(shares.page + shares.jobs)}`,
        `  styly a layout ${number(shares.layout)}, malování ${number(shares.paint)}`,
        `  zbytek ${number(shares.rest)} (paměť, systém), DOM ${number(changes)} zm.`,
      ]
      : []),
    ...(frame ? [`  prohlížeč hlásí: styly a layout ${number(frame.laid)}`] : []),
    ...(frame && frame.time >= WORTH ? [`  skript ${number(frame.time)}: ${frame.script.slice(0, 26)}`] : []),
    ...(touched.length ? [`  změněno: ${some(touched)}`] : []),
    ...(sweep ? [`  úklid paměti: ${sweep.full ? "velký" : "malý"}, data ${shrunk(sweep)}`] : []),
    ...(drawn.length ? [`  React kreslil: ${some(drawn)}`] : []),
    ...(extra.length ? [`  ${extra.join(", ")}`] : []),
    ...(fresh.ways.length ? [`  nová příprava na čipu: ${some(fresh.ways)}`] : []),
    ...(fresh.things.length ? [`  poprvé v obraze: ${some(fresh.things)}`] : []),
    ...(fresh.came.length ? [`  přibylo, data už v paměti: ${some(fresh.came)}`] : []),
    ...(page.length ? [`  nová vrstva stránky: ${some(page)}`] : []),
  ];
}

/** Attributes that change what is seen. The place of a thing is none of them, nothing has to be worked out again for that. */
const SEEN = ["class", "hidden", "inert", "disabled", "open"];
/**
 * Tells of every part of the page over the scene that gets a layer of its own: a new one, or one that begins to move. And of
 * how many things on the page have changed, whatever it was. Gives back what ends it.
 * @param own the panel, which does not count
 */
function watchPage(own: HTMLElement, layer: (name: string) => void, changed: (n: number, names: string[]) => void): () => void {
  const inPlay = (el: unknown): el is HTMLElement => el instanceof HTMLElement && !!el.closest(".play");
  const name = (el: Element) => el.classList[0] ?? el.localName;
  const moves = (e: Event) => {
    if (!inPlay(e.target) || (e instanceof TransitionEvent && !/opacity|transform|scale|rotate|translate/.test(e.propertyName))) return;
    // Whoever has announced it has had that layer all along.
    if (!/transform|opacity/.test(getComputedStyle(e.target).willChange)) layer(name(e.target));
  };
  const watch = new MutationObserver((all) => {
    let n = 0;
    const names = new Set<string>();
    for (const { target, addedNodes } of all) {
      if (own.contains(target)) continue;
      n++;
      const el = target instanceof Element ? target : target.parentElement;
      if (el) names.add(el.classList[0] ? `.${el.classList[0]}` : el.localName);
      for (const el of addedNodes) if (inPlay(el)) layer(name(el));
    }
    if (n) changed(n, [...names]);
  });
  watch.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: SEEN });
  document.addEventListener("animationstart", moves);
  document.addEventListener("transitionrun", moves);
  return () => {
    watch.disconnect();
    document.removeEventListener("animationstart", moves);
    document.removeEventListener("transitionrun", moves);
  };
}

/**
 * Measures what the browser makes of the page after every turn of the display. As soon as the game is done with the page, it is
 * asked how high it is. The browser has to work out all styles and all places right away then, and for this turn it is done with
 * it. There is no way to ask for the styles alone. What it still does until the next message comes through is painting, and handing the layers on. All of that
 * would have happened a moment later anyway.
 */
function watchLook(begin: (who: "layout" | "paint") => void, end: () => void): () => void {
  const { port1, port2 } = new MessageChannel();
  let painting = false;
  const painted = () => {
    if (painting) end();
    painting = false;
  };
  port1.onmessage = painted;
  const page = document.documentElement;
  watcher.settle = () => {
    painted();
    begin("layout");
    void page.offsetHeight;
    end();
    begin("paint");
    painting = true;
    port2.postMessage(0);
  };
  return () => {
    watcher.settle = null;
    port1.close();
  };
}

type Script = PerformanceEntry & { invoker?: string; sourceURL?: string; sourceFunctionName?: string; forcedStyleAndLayoutDuration?: number };
type Long = PerformanceEntry & { styleAndLayoutStart?: number; scripts?: Script[] };
/** What the browser itself says about its long turns. Chrome does, Safari knows nothing of the kind yet. */
function watchLong(tell: (frame: LongFrame) => void): () => void {
  if (!globalThis.PerformanceObserver?.supportedEntryTypes?.includes("long-animation-frame")) return () => {};
  const watch = new PerformanceObserver((list) => {
    for (const { startTime: at, duration: long, styleAndLayoutStart = 0, scripts = [] } of list.getEntries() as Long[]) {
      const forced = scripts.reduce((sum, s) => sum + (s.forcedStyleAndLayoutDuration ?? 0), 0);
      const own = (s: Script) => s.duration - (s.forcedStyleAndLayoutDuration ?? 0);
      const top = scripts.reduce<Script | null>((a, b) => (a && own(a) >= own(b) ? a : b), null);
      tell({
        at, long, laid: forced + (styleAndLayoutStart ? Math.max(0, at + long - styleAndLayoutStart) : 0),
        script: top ? [top.invoker, top.sourceFunctionName].filter(Boolean).join(" ") || "?" : "", time: top ? own(top) : 0,
      });
    }
  });
  watch.observe({ type: "long-animation-frame", buffered: false });
  return () => watch.disconnect();
}

/** Whatever a finger, a mouse or a key tells the page. */
const EVENTS = ["pointerdown", "pointermove", "pointerup", "pointercancel", "touchstart", "touchmove", "touchend", "mousedown", "mousemove", "mouseup", "click", "wheel", "keydown", "keyup"];
/** Tells when somebody begins to listen to an event, and when all of them have heard it. */
function watchEvents(begin: () => void, end: () => void): () => void {
  for (const e of EVENTS) {
    window.addEventListener(e, begin, { capture: true, passive: true });
    window.addEventListener(e, end, { passive: true });
  }
  return () => {
    for (const e of EVENTS) {
      window.removeEventListener(e, begin, { capture: true });
      window.removeEventListener(e, end);
    }
  };
}

/** Tells when a sound is being made and when that is done. */
function watchSounds(begin: () => void, end: () => void): () => void {
  const all = sound as unknown as Record<string, unknown>;
  const plain = { ...all };
  for (const [name, make] of Object.entries(plain)) {
    if (typeof make !== "function") continue;
    all[name] = (...how: unknown[]) => {
      begin();
      const made = make.apply(sound, how);
      end();
      return made;
    };
  }
  return () => void Object.assign(all, plain);
}

const row: CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "center", height: ROW, width: "100%", borderTop: "1px solid rgb(255 255 255 / 0.18)", cursor: "pointer", pointerEvents: "auto", touchAction: "pan-y" };
/** What a switch has changed: milliseconds for one picture before and after. */
type Price = { from: number; to: number };
const priced = ({ from, to }: Price) => `${number(from, 1)} → ${number(to, 1)} (${to > from ? "+" : "−"}${number(Math.abs(to - from), 1)})`;

/** Leaves out parts of the picture while the game goes on. Each tap measures what one picture costs before and after it. */
function Switches({ onStill }: { onStill(): void }) {
  const [, again] = useState(0);
  const [prices, setPrices] = useState<Partial<Record<Switch | "dots", Price>>>({});
  const [busy, setBusy] = useState("");
  const price = () => {
    const gl = chip();
    const time = gl ? priceNow(gl) : NaN;
    // The game stands still for that long, and that is no stall.
    onStill();
    return time;
  };
  const change = (what: Switch | "dots", how: () => void) => {
    const from = price();
    how();
    const to = price();
    setPrices((p) => ({ ...p, [what]: { from, to } }));
    again((n) => n + 1);
  };
  const flip = (what: Switch) => change(what, () => turnSwitch(what, trial.off.has(what)));
  const dots = () => {
    const all = [null, ...dotsHere()];
    change("dots", () => void (trial.dots = all[(all.indexOf(trial.dots) + 1) % all.length]));
  };
  /** One after the other is left out for a moment. What is measured before and after it makes up for the scene that goes on. */
  const all = async () => {
    const found: typeof prices = {};
    for (const what of NAMES) {
      if (trial.off.has(what)) continue;
      setBusy(SWITCHES[what]);
      await new Promise((done) => setTimeout(done, 120));
      const before = price();
      turnSwitch(what, false);
      const to = price();
      turnSwitch(what, true);
      found[what] = { from: (before + price()) / 2, to };
      setPrices({ ...found });
    }
    setBusy("");
  };
  const saves = (what: Switch) => (prices[what] ? prices[what].from - prices[what].to : -Infinity);
  // The most expensive one comes first as soon as all of them have been measured.
  const sorted = NAMES.every((what) => prices[what]) && !busy ? [...NAMES].sort((a, b) => saves(b) - saves(a)) : NAMES;
  return (
    <div style={{ marginTop: 6, fontSize: LOG.size }}>
      <div style={row} onClick={dots}>
        <span>pixely: {trial.dots === null ? "podle úrovně" : `${number(trial.dots, 1)}×`}</span>
        <span>{prices.dots && priced(prices.dots)}</span>
      </div>
      {sorted.map((what) => (
        <div key={what} style={row} onClick={() => !busy && flip(what)}>
          <span>{trial.off.has(what) ? "☐" : "☑"} {SWITCHES[what]}</span>
          <span>{prices[what] && priced(prices[what])}</span>
        </div>
      ))}
      <div style={row} onClick={() => { early.on = !early.on; again((n) => n + 1); }}>
        <span>{early.on ? "☑" : "☐"} kreslit s předstihem</span>
      </div>
      <div style={{ ...row, color: "#ffc629" }} onClick={() => !busy && void all()}>{busy ? `měřím: ${busy}…` : "změřit všechno (ms na snímek)"}</div>
    </div>
  );
}

/** For comparing browsers and devices: pictures a second, how even they are and how much there is in them. A tap starts counting anew. */
export function PerfPanel() {
  const [open, setOpen] = useState(false);
  const opened = useRef(open);
  const still = useRef(() => {});
  const frame = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLDivElement>(null);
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
    /** Shaders that were made late before the last tap on the panel. */
    let shaders = 0;
    let since = 0;
    let drawn = 0;
    let written = 0;
    let due = false;
    /** The last tap on a bar, and the longest picture after it. */
    let tap: (Tap & { most: number }) | null = null;
    /** The first shaders that were made late: by whom, during what and when. */
    const made: { name: string; phase: string; at: number }[] = [];
    const parts = new Stalls();
    const rhythm = new Rhythm();
    const smooth = new Smooth();
    /** The last turn that had a picture. */
    let shown: Turn | null = null;
    /** How often React has drawn since the last tap on the panel, and how many things on the page have changed. */
    let commits = 0;
    let changes = 0;
    const browser = browserHere();
    const scales = scalesHere();
    let lines = 0;
    reset.current = () => {
      stalls = longest = commits = changes = parts.list.length = made.length = 0;
      rhythm.clear();
      smooth.clear();
      scales?.clear();
      shaders = last?.late ?? 0;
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
      const onServer = versionOnServer();
      const share = (v: number) => number(v * 100);
      const whole = (size[0] * size[1]) / scale ** 2;
      text.current!.textContent = [
        `FPS ${number((1000 * count) / sum).padStart(3)}  1% low ${number(1000 / late).padStart(3)}`,
        `verze ${VERSION}${onServer === null ? "" : onServer === VERSION ? " (nejnovější)" : ` (na serveru ${onServer})`}`,
        `takt ${number(turned / turns ? 1000 / (turned / turns) : NaN)} Hz, ${browser}`,
        `záseky > ${STALL} ms: ${stalls}, nejdelší ${number(longest)} ms`,
        `nové shadery během hry: ${number(now.late - shaders)}`,
        `klik na bar: ${tap ? `jezdec stojí za ${number(tap.late)} ms` : "–"}`,
        tap ? `  po dotyku +${tap.more} sn., pak ≤ ${number(tap.most)} ms` : "",
        `rozlišení ${share(scale)} %, ${number(now.dots, 2)} z DPR ${number(window.devicePixelRatio, 2)}`,
        `canvas ${size[0]} × ${size[1]}`,
        `rozpočet pixelů ${Number.isFinite(now.limit) ? `${million(now.limit)} z ${million(whole)} Mpx` : `celých ${million(whole)} Mpx`}`,
        change ? `změna ${share(change.from)} → ${share(change.to)} % před ${number(Math.max(0, now.at / 1000 - change.at))} s:` : "změna rozlišení: žádná",
        change ? `  ${REASONS[change.why](number(change.time, 1))}` : "",
        `kvalita ${now.level}, JS ${number(work / count, 1)} ms`,
        `${number(now.calls)} draw callů, ▲ ${number(now.triangles)}, ${mega(keptNow()?.bytes ?? 0)} MB`,
        `data v JS ${scales ? `${mega(scales.bytes)} MB, úklidy: ${scales.times.small} + ${scales.times.full} velké` : "?"}`,
        scales?.full ? `  velký před ${number((now.at - scales.full.at) / 1000)} s: ${shrunk(scales.full)}` : "",
        `React ${fibers.found ? `${number(commits)}×` : "?"}, DOM ${number(changes)} zm. / ${number(n - since)} sn.`,
      ].join("\n");
      const cells = (first: string, ...rest: string[]) => first.padEnd(11) + rest.map((cell) => cell.padStart(7)).join("");
      const row5 = (first: string, ...rest: string[]) => first.padEnd(9) + rest.map((cell) => cell.padStart(6)).join("");
      table.current!.textContent = [
        cells("ms po sobě", number(rhythm.tick, 1), number(2 * rhythm.tick, 1), "jiné", "odch."),
        ...Object.keys(BEATS).map((part) => {
          const { all, one, two, other, off } = rhythm.of(part);
          const shared = (n: number) => (all ? `${number((100 * n) / all, 1)}%` : "–");
          return cells(part, shared(one), shared(two), shared(other), all ? number(off, 1) : "–");
        }),
        row5("kroky hry", "0", "1", "2+", "kam.", "míč"),
        ...Object.keys(BEATS).map((part) => {
          const { none, one, more, camera, ball } = smooth.of(part);
          const all = none + one + more;
          const shared = (n: number) => (all ? `${number((100 * n) / all, n === all ? 0 : 1)}%` : "–");
          const off = (v: number) => (Number.isNaN(v) ? "–" : `±${number(100 * v, v < 0.1 ? 1 : 0)}%`);
          return row5(part, shared(none), shared(one), shared(more), off(camera), off(ball));
        }),
        // A stall stops everything, and the display shows the old picture again and again. Those belong to the stalls below, the game itself has skipped nothing.
        `z toho 0 v zásecích ${Object.keys(BEATS).map((part) => {
          const { none, held, one, more } = smooth.of(part);
          return none ? number((100 * held) / (none + one + more), 1) : "–";
        }).join(" / ")} %`,
      ].join("\n");
      turns = turned = 0;
      const all = made.map(({ name, phase, at }) => `shader: ${name}, ${phase}, před ${number((now.at - at) / 1000)} s`);
      all.push(...parts.list.flatMap((stall) => told(stall, now.at)));
      if (all.length && toolbar()) all.push("(běží i lišta Vercelu)");
      if (all.length || lines) log.current!.textContent = all.join("\n");
      lines = all.length;
      const height = `${opened.current ? OPEN : heightWith(lines)}px`;
      if (frame.current!.style.height !== height) frame.current!.style.height = height;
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
    const end = () => parts.end(performance.now());
    watcher.begin = (who) => parts.begin(who, performance.now(), watcher.scene);
    watcher.end = end;
    fibers.drawn = (names) => {
      commits++;
      parts.drew(names);
    };
    const ends = [
      watchPage(frame.current!, (name) => parts.layer(name), (many, names) => {
        changes += many;
        parts.changed(many, names);
      }),
      watchLook((who) => watcher.begin?.(who), end),
      watchLong((long) => parts.frame(long)),
      watchEvents(() => watcher.begin?.("events"), end),
      watchSounds(() => watcher.begin?.("sounds"), end),
    ];
    if (scales) scales.hear = (sweep) => parts.swept(sweep);
    const clock = setInterval(() => parts.beat(performance.now()), BEAT);
    watcher.turn = (now) => {
      const phase = playing();
      parts.turn(now, phase, STALL);
      for (const name of now.fresh.shaders) if (made.length < NAMED) made.push({ name, phase, at: now.at });
      const before = last;
      last = now;
      if (now.first || !before) {
        if (now.painted) painted = now.at;
        shown = now.painted ? now : null;
        return;
      }
      const gap = now.at - before.at;
      turned += gap;
      turns++;
      rhythm.turn(gap);
      longest = Math.max(longest, gap);
      if (gap > STALL) stalls++;
      if (!now.painted) return;
      if (painted >= 0) {
        const k = n++ % KEPT;
        at[k] = now.at;
        gaps[k] = now.at - painted;
        works[k] = now.work;
        const part = beatOf(phase);
        if (part) rhythm.picture(part, gaps[k]);
        // A display that is faster than anybody needs may get only every second picture, and each of those is two of its turns long.
        const tick = now.tick * (now.full ? 1 : 2);
        if (part && shown) smooth.picture(part, gaps[k] / tick, (now.time - shown.time) / tick, tick, now.camera, now.ball);
        else smooth.cut();
        if (tap && now.at >= tap.at && now.at - tap.at < TAPPED) tap.most = Math.max(tap.most, gaps[k]);
      }
      painted = now.at;
      shown = now;
      if (due || (now.at - drawn < EVERY.graph && now.at >= drawn)) return;
      // After this picture has gone out and not as a part of it.
      due = true;
      drawn = now.at;
      setTimeout(() => {
        due = false;
        if (!text.current) return;
        timed("panel", () => {
          if (now.at - written < EVERY.text && now.at >= written) return draw(now);
          written = now.at;
          write(now);
        });
      });
    };
    // A hidden page has no pictures, and that is no stall.
    const away = () => {
      last = shown = null;
      parts.skip();
    };
    still.current = away;
    document.addEventListener("visibilitychange", away);
    return () => {
      watcher.turn = watcher.tap = watcher.begin = watcher.end = fibers.drawn = null;
      if (scales) scales.hear = null;
      clearInterval(clock);
      ends.forEach((stop) => stop());
      document.removeEventListener("visibilitychange", away);
    };
  }, []);
  const toggle = () => {
    opened.current = !open;
    frame.current!.style.height = `${open ? heightWith(0) : OPEN}px`;
    setOpen(!open);
  };
  return (
    <div ref={frame} style={box} aria-hidden="true">
      <div style={{ cursor: "pointer", pointerEvents: "auto" }} onClick={() => reset.current()}>
        <div ref={text} style={{ height: (open ? 1 : LINES) * LINE, contain: "strict" }}>{`FPS –\nverze ${VERSION}`}</div>
        <div ref={table} style={{ display: open ? "none" : "block", height: TABLE, paddingTop: 5, boxSizing: "border-box", fontSize: LOG.size, lineHeight: `${LOG.line}px`, contain: "strict" }} />
        <canvas ref={graph} style={{ display: open ? "none" : "block", width: GRAPH.width, height: GRAPH.height, marginTop: 5, willChange: "transform" }} />
      </div>
      <div style={{ ...row, marginTop: 4, color: "#ffc629" }} onClick={toggle}>{open ? "▾ přepínače" : "▸ přepínače: co kolik stojí"}</div>
      {open && <Switches onStill={() => still.current()} />}
      <div ref={log} style={{ display: open ? "none" : "block", marginTop: 6, fontSize: LOG.size, lineHeight: `${LOG.line}px` }} />
    </div>
  );
}
