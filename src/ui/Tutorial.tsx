"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { onFrame } from "@/game/frames";
import { live } from "@/game/live";
import { useGame, type Phase } from "@/game/store";
import { POWER_MAX } from "@/game/strokeconfig";
import { endTutorial, hasAimed, LAST, markAim, nextStep, NUMBER, tried as done, useTutorial, waits, type Step } from "@/game/tutorial";
import { useText, type Key } from "@/i18n";
import { Icon } from "./Icon";
import { strokeTap } from "./Meter";

/** Part of the screen that stays bright and can be touched, in pixels. */
type Box = { x: number; y: number; w: number; h: number };
/** The picture of the course between the panels. All other places are elements of the page. */
const SCENE = "scene";
const WIND = ".hud-nav .wind:not(.sky-now)";
const GAUGE = ".controls .slot";
/** What stands above the bar has to be bright too: the tag of the stopped needle and the flag of the hole, in pixels. */
const ABOVE = { tag: 34, flag: 9 };

type View = {
  title: Key; text: Key; show: string[];
  /** The card lies where the club and the button are. They are not needed in that moment. */
  low?: boolean;
  /** Room above the bar. */
  above?: number;
  /** Way the finger goes. */
  drag?: "sideways" | "around";
};

/** What is shown and said, null while there is a shot to be watched. */
function viewOf(step: Step, tried: boolean, phase: Phase, near: boolean): View | null {
  const gauge = [GAUGE, ".controls .swing"];
  const aiming = phase === "aim";
  const running = phase === "line" || phase === "locked";
  const above = phase === "locked" ? ABOVE.tag : phase === "power" ? ABOVE.flag : 0;
  switch (step) {
    case "aim": return { title: "tour.aim.title", text: "tour.aim", show: [SCENE], low: true, drag: "sideways" };
    case "club": return { title: "tour.club.title", text: "tour.club", show: [GAUGE, ".controls .club-panel"] };
    case "swing": return { title: "tour.line.title", text: "tour.swing", show: [".controls .swing"] };
    case "line": return running ? { title: "tour.line.title", text: "tour.line", show: gauge, above } : null;
    case "power": return phase === "power" ? { title: "tour.power.title", text: near ? "tour.power" : "tour.powerFar", show: gauge, above } : null;
    case "wind": return { title: "tour.wind.title", text: "tour.wind", show: [SCENE, WIND], low: true, drag: "sideways" };
    case "putt": return { title: "tour.putt.title", text: "tour.putt", show: [SCENE], low: true, drag: "around" };
    case "roll":
      if (aiming) return { title: "tour.putt.title", text: "tour.roll", show: [".controls .swing"] };
      if (running) return { title: "tour.putt.title", text: "tour.rollLine", show: gauge, above };
      return phase === "power" ? { title: "tour.putt.title", text: "tour.rollPower", show: gauge, above } : null;
    case "menu": return { title: "tour.menu.title", text: tried ? "tour.menuDone" : "tour.menu", show: [".hud-nav .icon-btn:nth-of-type(2)", ".hud-nav .icon-btn:nth-of-type(3)"], low: true };
  }
}

/** Some things are on the page twice, but only one of them is seen, see Play.tsx. */
const find = (selector: string) => document.querySelector(`${selector}:not([data-away], [data-away] *)`)?.getBoundingClientRect();
/** A phone held sideways has the card at its left side, see the end of globals.css. */
const isSideways = () => window.matchMedia("(orientation: landscape) and (max-height: 540px)").matches;

/** The part of the picture that no panel covers. */
function sceneBox(card: DOMRect): Box | null {
  const [nav, hole, top] = [find(".hud-nav"), find(".hole-card"), find(".hud-top")];
  if (!nav || !hole || !top) return null;
  const [w, h] = [window.innerWidth, window.innerHeight];
  const [left, right, up, down] = isSideways()
    ? [card.right + 10, nav.left - 10, 10, h - 10]
    : w >= 700 ? [hole.right + 10, nav.left - 10, 10, card.top - 12] : [8, w - 8, top.bottom + 10, card.top - 12];
  return { x: left, y: up, w: right - left, h: down - up };
}

const AROUND = 6;
function boxOf(selector: string, card: DOMRect, above: number): Box | null {
  if (selector === SCENE) return sceneBox(card);
  const r = find(selector);
  const up = AROUND + (selector === GAUGE ? above : 0);
  return r?.width ? { x: r.left - AROUND, y: r.top - up, w: r.width + 2 * AROUND, h: r.height + up + AROUND } : null;
}

/** The places as they are right now. */
const found: Box[] = [];
const whole = ({ x, y, w, h }: Box): Box => ({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) });
const isSame = (a: Box, b?: Box): boolean => !!b && Math.round(a.x) === b.x && Math.round(a.y) === b.y && Math.round(a.w) === b.w && Math.round(a.h) === b.h;

const ROUND = 20;
const outline = ({ x, y, w, h }: Box) =>
  `M${x + ROUND} ${y}h${w - 2 * ROUND}a${ROUND} ${ROUND} 0 0 1 ${ROUND} ${ROUND}v${h - 2 * ROUND}a${ROUND} ${ROUND} 0 0 1 ${-ROUND} ${ROUND}h${2 * ROUND - w}a${ROUND} ${ROUND} 0 0 1 ${-ROUND} ${-ROUND}v${2 * ROUND - h}a${ROUND} ${ROUND} 0 0 1 ${ROUND} ${-ROUND}z`;

/** Lowest point of the golfer in the picture as a share of its height, with some ground below his feet. */
const FEET = 0.75;

/**
 * Tutorial over the game: everything but the thing it talks about is dark and cannot be touched, a card says what to do.
 * It stands on the page from the moment the course is known, because the player may ask for it in the middle of a hole.
 * @param opened  the player looks at the scorecard or at the settings
 * @param waiting the loading screen is still there
 */
export const Tutorial = memo(function Tutorial({ opened, waiting }: { opened: boolean; waiting: boolean }) {
  const now = useTutorial((s) => s.step);
  const known = useGame((s) => !!s.course);
  return known && <Guided now={waiting ? null : now} opened={opened} />;
});

/** What the card says while nobody sees it. */
const FIRST: Step = "aim";

/** @param now null while there is no tutorial. Then it asks the game for nothing, so that a tap has nothing to do here. */
function Guided({ now, opened }: { now: Step | null; opened: boolean }) {
  const { t } = useText();
  const [last, setLast] = useState<Step>(FIRST);
  if (now && now !== last) setLast(now);
  const step = now ?? last;
  const tried = useTutorial((s) => !!now && s.tried);
  const phase = useGame((s) => (now ? s.phase : "loading"));
  const near = useGame((s) => !now || s.mark <= POWER_MAX);
  const club = useGame((s) => (now ? s.club : null));
  const card = useRef<HTMLElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [moving, setMoving] = useState(false);
  const view = now && viewOf(now, tried, phase, near);
  const { low = false, above = 0 } = view ?? {};
  /** While there is only a shot to be watched, the card keeps what it has said and is out of sight. */
  const kept = useRef<View>(viewOf(FIRST, false, "aim", true));
  useLayoutEffect(() => {
    if (view) kept.current = view;
  });
  // The controls make room for the card.
  useLayoutEffect(() => {
    const hud = document.querySelector(".hud");
    hud?.toggleAttribute("data-low", low);
    return () => void hud?.removeAttribute("data-low");
  }, [low]);
  const show = view?.show.join() ?? "";

  useEffect(() => {
    if (now === "menu" && opened) done();
  }, [now, opened]);
  const first = useRef({ now, club });
  useEffect(() => {
    if (first.current.now !== now) first.current = { now, club };
    else if (now === "club" && club !== first.current.club) done();
  }, [now, club]);

  // The page moves for many reasons, from a turned phone to a new line of text. So the places are looked up in every frame.
  const on = !!view;
  useEffect(() => {
    if (!on) return;
    const mark = markAim();
    const aims = step === "aim" || step === "wind" || step === "putt";
    setMoving(false);
    const names = show ? show.split(",") : [];
    let last: Box[] | null = null;
    const look = () => {
      const own = card.current?.getBoundingClientRect();
      if (own) {
        let n = 0;
        let same = !!last;
        for (const name of names) {
          const box = boxOf(name, own, above);
          if (!box) continue;
          found[n] = box;
          same &&= isSame(box, last?.[n]);
          n++;
        }
        // React hears of it only when something has really moved.
        if (!same || n !== last!.length) setBoxes((last = found.slice(0, n).map(whole)));
        // On a low screen the card would hide the ball, so the picture goes up a little.
        live.raise = low && !isSideways() ? Math.max(0, Math.round(FEET * window.innerHeight - own.top)) : 0;
      }
      if (aims && hasAimed(mark)) {
        setMoving(true);
        done();
      }
    };
    look();
    const stop = onFrame(look);
    return () => {
      stop();
      live.raise = 0;
    };
  }, [on, step, show, low, above]);

  const ready = !!now && tried && waits(step);
  // Whoever plays with keys goes on with Enter.
  useEffect(() => {
    if (ready && !opened) next.current?.focus({ preventScroll: true });
  }, [ready, opened]);

  // Stops a needle as directly as the area of the game does, see `Touch` in Play.tsx.
  const veil = useCallback((el: SVGPathElement | null) => {
    if (!el) return;
    const down = (e: PointerEvent) => strokeTap(e.timeStamp);
    el.addEventListener("pointerdown", down);
    return () => el.removeEventListener("pointerdown", down);
  }, []);

  const skip = (seen: boolean) => <button type="button" className="tour-skip" tabIndex={seen ? 0 : -1} onClick={endTutorial}>{t("tour.skip")}</button>;
  const drawn = view ?? kept.current!;
  const [w, h] = now ? [window.innerWidth, window.innerHeight] : [0, 0];
  const scene = view?.drag && !moving && boxes[0];
  const name = `tour ${drawn.low ? "low" : ""}`;
  return (<>
    <div className={now ? "tour" : "tour gone"} aria-hidden={on || !now}>
      <div className={now && !on ? "tour-watch" : "tour-watch off"}>{skip(!!now && !on)}</div>
    </div>
    <div className={!now ? `${name} gone` : on ? name : `${name} off`} data-step={on ? step : undefined} aria-hidden={!on}>
      <svg className="tour-veil" aria-hidden="true">
        {/* The gauge can be stopped anywhere, as in the game. */}
        <path fillRule="evenodd" d={`M0 0h${w}v${h}h${-w}z${boxes.map(outline).join("")}`} ref={veil} />
        {boxes.map((b, i) => <path key={i} className="ring" d={outline(b)} />)}
      </svg>
      {scene && (
        <span className={`tour-drag ${drawn.drag}`} style={{ left: scene.x + scene.w / 2, top: scene.y + Math.min(scene.h * 0.42, scene.h - 170) }} aria-hidden="true">
          <Icon name={drawn.drag!} size={34} />
        </span>
      )}
      <section className="tour-card" ref={card} aria-label={t(drawn.title)}>
        <header>
          <h2>{t(drawn.title)}</h2>
          <span aria-label={t("tour.step", { n: NUMBER[step], total: LAST })}>{NUMBER[step]} / {LAST}</span>
        </header>
        <p aria-live="polite">{t(drawn.text)}</p>
        <footer>
          {skip(on)}
          {waits(step) && <button ref={next} type="button" className="btn" tabIndex={on ? 0 : -1} disabled={!tried} onClick={nextStep}>{t(step === "menu" ? "tour.end" : "tour.next")}</button>}
        </footer>
      </section>
    </div>
  </>);
}
