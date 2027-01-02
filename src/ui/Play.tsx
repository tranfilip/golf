"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { clubById, clubChoice, CLUBS, isPutter, liePower, type Club, type ClubId } from "@/game/clubs";
import type { MadeTheme } from "@/game/course/types";
import { timeOf } from "@/game/daylight";
import { frameTime, onFrame } from "@/game/frames";
import { dist } from "@/game/geom";
import { live } from "@/game/live";
import { useLoading } from "@/game/loading";
import { reachOf } from "@/game/reach";
import { formatToPar, isFeat, scoreKey, toPar } from "@/game/rules";
import { canSkip, isAiming, useGame } from "@/game/store";
import { zoneOf } from "@/game/stroke";
import { POWER_MAX } from "@/game/strokeconfig";
import { Surf, SURFACE_KEYS } from "@/game/surface";
import { nextStep, offerTutorial, readyTutorial, startTutorial, strikes, useTutorial } from "@/game/tutorial";
import { sound } from "@/game/sound";
import { groundIn } from "@/game/weather";
import { useText, type Key } from "@/i18n";
import { pathOf } from "@/lib/address";
import { titleOf } from "@/lib/courses";
import { WEBKIT } from "@/lib/engine";
import { AWARDS, type AwardId } from "@/lib/awards";
import { INSIDE, show } from "@/lib/inside";
import { keepCourse } from "@/lib/pwa";
import { isStale } from "@/lib/version";
import { useSettings } from "@/lib/settings";
import { loadBest, type Lang } from "@/lib/storage";
import { useNews } from "@/lib/trophies";
import { useWardrobe } from "@/lib/wardrobe";
import { hasWebGL } from "@/lib/webgl";
import { AwardIcon } from "./AwardIcon";
import { RoundAwards } from "./Awards";
import { Icon } from "./Icon";
import { offPercent, PowerGauge, strokeTap, SwayGauge, zoneKey } from "./Meter";
import { write } from "./write";
import { push } from "./Press";
import { Scorecard } from "./Scorecard";
import { Settings, Sources } from "./Settings";
import { Sheet } from "./Sheet";
import { SkyIcon } from "./SkyIcon";
import { useIsPhase, usePhase } from "./steps";
import { Tutorial } from "./Tutorial";
import { useAddress } from "./useAddress";

const GameCanvas = dynamic(() => import("@/scene/GameCanvas").then((m) => m.GameCanvas), { ssr: false });
/** Tool for the development, a build for the players does not even have it in its files. */
const PuttDebug = process.env.NODE_ENV === "production" ? null : dynamic(() => import("./PuttDebug").then((m) => m.PuttDebug), { ssr: false });

if (INSIDE) show({ game: useGame, settings: useSettings, live });

type Panel = "card" | "settings" | null;

/** Milliseconds in which the cup on the loading screen opens up to the whole screen, a little more than in globals.css. */
const OPENING = 550;

export function Play({ courseId, titles }: { courseId: string; titles: Record<Lang, string> }) {
  const { t, lang } = useText();
  const router = useRouter();
  const init = useSettings((s) => s.init);
  const dress = useWardrobe((s) => s.init);
  const open = useGame((s) => s.open);
  const close = useGame((s) => s.close);
  // Nothing here goes by the phase itself. The whole page would be gone through again with every tap otherwise.
  const loading = useIsPhase("page", "loading");
  const error = useGame((s) => s.error);
  const loaded = useGame((s) => s.course?.id);
  const curtain = useGame((s) => s.curtain);
  const drawn = useGame((s) => s.drawn);
  const [panel, setPanel] = useState<Panel>(null);
  const [webgl, setWebgl] = useState(true);

  useEffect(() => {
    init();
    dress();
    setWebgl(hasWebGL());
    offerTutorial();
    void open(courseId);
    return close;
  }, [courseId, init, dress, open, close]);
  // For globals.css, which has some rules for Safari alone.
  useEffect(() => void document.documentElement.toggleAttribute("data-webkit", WEBKIT), []);
  useAddress(titles, courseId);
  useEffect(() => {
    if (loaded) keepCourse(loaded);
  }, [loaded]);

  // From the settings the tutorial can be started.
  useEffect(() => {
    if (panel === "settings") readyTutorial();
  }, [panel]);

  const waiting = loading || (!drawn && !curtain);
  /** The loading screen stays until the game has opened up all over it. */
  const [opening, setOpening] = useState(true);
  useEffect(() => {
    if (waiting) return setOpening(true);
    const gone = setTimeout(() => setOpening(false), OPENING);
    return () => clearTimeout(gone);
  }, [waiting]);

  // Next.js would go on with the scripts that are there. A newer version needs a new page.
  const leave = useCallback(() => (isStale() ? location.assign(pathOf(lang)) : router.push(pathOf(lang))), [router, lang]);
  const shut = useCallback(() => setPanel(null), []);
  useKeys();
  if (!webgl) return <Notice text={t("error.webgl")} action={t("done.home")} onAction={leave} />;
  if (error) return <Notice text={t("error.title")} action={t("error.retry")} onAction={() => void open(courseId)} />;

  return (
    <>
      {(waiting || opening) && <Loading />}
      <main className={waiting ? "play waiting" : opening ? "play opening" : "play"}>
        <div className="canvas">
          <GameCanvas paused={panel !== null} />
        </div>
        <div className={curtain ? "curtain closed" : "curtain"} />
        <Touch />
        <Labels />
        <Hud onPanel={setPanel} waiting={waiting} />
        <Tutorial opened={panel !== null} waiting={waiting} />
        {PuttDebug && <PuttDebug />}
        <HoleResult />
        <Praise />
        <RoundResult onLeave={leave} />
        <Card open={panel === "card"} onClose={shut} />
        <Options open={panel === "settings"} onClose={shut} onLeave={leave} />
      </main>
    </>
  );
}

/** What was there when this was seen the last time. It only follows what changes for as long as somebody looks at it, nobody pays for a table that is out of sight. */
function useWhile<T>(on: boolean, read: (s: ReturnType<typeof useGame.getState>) => T): T {
  const kept = useRef<T>(undefined);
  return useGame((s) => {
    if (on || !kept.current) kept.current = read(s);
    return kept.current;
  });
}

/** The scorecard over the game. */
const Card = memo(function Card({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t, lang } = useText();
  const course = useGame((s) => s.course);
  const round = useWhile(open, (s) => s.round);
  if (!course || !round) return null;
  return (
    <Sheet title={t("card.title")} open={open} onClose={onClose}>
      <p className="sheet-sub">{titleOf(course, lang)}</p>
      <Scorecard holes={course.holes} scores={round.scores} current={round.scores.length + 1} />
    </Sheet>
  );
});

/** The settings over the game. Each time they are opened they begin with the first page. */
const Options = memo(function Options({ open, onClose, onLeave }: { open: boolean; onClose(): void; onLeave(): void }) {
  const [times, setTimes] = useState(0);
  const close = () => {
    onClose();
    setTimes(times + 1);
  };
  return (
    <Settings
      key={times} open={open} onClose={close} onLeave={onLeave}
      onRestart={() => {
        close();
        useGame.getState().restart();
      }}
      onTutorial={() => {
        close();
        startTutorial();
      }}
    />
  );
});

/** Milliseconds after a change of the phase until the keys follow it. Nobody is that quick, and the picture right after a tap has enough to do. */
const KEYS = 150;
/** Buttons that are not seen are left out by the Tab key, and the one that the player has just used lets go of it. */
function useKeys(): void {
  useEffect(() => {
    let wait = 0;
    const follow = () => {
      for (const el of document.querySelectorAll<HTMLElement>(".play .hud button, .play .result button")) {
        const away = !!el.closest(AWAY);
        if (away !== el.tabIndex < 0) el.tabIndex = away ? -1 : 0;
        if (away && el === document.activeElement) el.blur();
      }
      const clubs = document.querySelector(".clubs");
      clubs?.toggleAttribute("data-still", !!clubs.closest(AWAY));
    };
    const later = () => {
      clearTimeout(wait);
      wait = window.setTimeout(follow, KEYS);
    };
    later();
    const stop = useGame.subscribe((s, before) => {
      if (s.phase !== before.phase || s.drawn !== before.drawn || s.lie !== before.lie) later();
    });
    return () => {
      stop();
      clearTimeout(wait);
    };
  }, []);
}

function Notice({ text, action, onAction }: { text: string; action: string; onAction(): void }) {
  return (
    <main className="notice">
      <h1>{text}</h1>
      <button type="button" className="btn" onClick={onAction}>{action}</button>
    </main>
  );
}

/** Pixels from where the ball starts to the middle of the hole, and to where it waits in front of the hole until all is ready. Its place on the screen is in globals.css. */
const ROLL = { hole: 220, lip: 184 };

/** Seen from above. The ball rolls by transitions of the style, so it runs smoothly from step to step even while the page is busy. */
function Loading() {
  const { t } = useText();
  const done = useLoading((s) => s.done);
  const x = done < 1 ? ROLL.lip * done : ROLL.hole;
  return (
    <div className="loading" role="status">
      <div
        className={done < 1 ? "roll" : "roll holed"} role="progressbar" aria-label={t("loading")}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(done * 100)}
      >
        <i className="cup" />
        <span className="ball" style={{ transform: `translateX(${x}px)` }}>
          <span>
            {/* The top of a rolling ball runs ahead of its middle by as much as the ball has moved. */}
            <svg width="240" height="20" aria-hidden style={{ transform: `translateX(${x - ROLL.hole}px)` }}>
              <pattern id="dimples" width="7" height="8" patternUnits="userSpaceOnUse">
                <path d="M1.75 2h0M5.25 6h0" />
              </pattern>
              <rect width="240" height="20" fill="url(#dimples)" />
            </svg>
          </span>
        </span>
      </div>
      <p>{t("loading")}</p>
    </div>
  );
}

const NOBODY = -1;

// The parts of the screen below are drawn again only when something of their own changes. A tap changes the phase, and nothing
// that has nothing to do with it may take a part of the picture that follows.
//
// All of them are there from the first picture on, even those that are seen much later: a new part of the page needs a layer
// of its own over the scene, and in Safari the same chip that draws the scene has to make and to fill it. A phone stands still
// for a moment then. So whatever has its time later is only out of sight until then, see `.off` in globals.css.
//
// `inert` would keep it away from fingers, keys and readers. But everything inside inherits it, so the browser goes through all
// of that and may paint it anew, just when a bar begins to run. So a part that is out of sight only has a mark. Readers leave it
// out by `aria-hidden`, keys a moment later by `useKeys`, and what a finger does there belongs to the scene, see `Touch`.

/** @param on whether it is seen right now */
const seen = (on: boolean, name: string) => (on ? name : `${name} off`);
/** The mark of a part that is out of sight, or has nothing to say to a finger. Nothing about the way it looks goes by it. */
const away = (gone: boolean) => ({ "data-away": gone ? "" : undefined, "aria-hidden": gone || undefined });
const AWAY = "[data-away]";

/** The last text there was. A part that leaves keeps what it says, so that nothing has to be painted for it. */
function useLast(text: string | null): string | null {
  const [last, setLast] = useState(text);
  if (text !== null && text !== last) setLast(text);
  return text ?? last;
}

/**
 * Whole screen is the controller: drag to aim, tap to lock the direction and the power or to skip the fly-over.
 * Whatever a press does first, it can go on as a drag, so the shot turns with the very first move of the finger.
 */
const Touch = memo(function Touch() {
  const area = useRef<HTMLDivElement>(null);
  // Listens on the area itself and not through React: a needle has to stop before anything else happens, and a finger that
  // turns the shot moves with every picture. A move only adds up numbers. Whatever follows from them, the way of the ball
  // above all, is worked out once for each picture, however many moves there are between two of them, see `renew` in store.ts.
  useEffect(() => {
    const el = area.current!;
    /** The finger that holds the shot and where it was last. */
    let [held, x, y] = [NOBODY, 0, 0];
    const grab = (e: PointerEvent) => {
      held = e.pointerId;
      x = e.clientX;
      y = e.clientY;
      try {
        el.setPointerCapture(held);
      } catch {
        // The finger is gone already. Its last move has still been seen.
      }
    };
    // For globals.css. It stands here and nowhere higher up, where it would be asked about for everything on the page.
    const tell = () => void (el.dataset.phase = useGame.getState().phase);
    tell();
    const untold = useGame.subscribe((s, before) => void (s.phase !== before.phase && tell()));
    const down = (e: PointerEvent) => {
      if (e.button > 0) return;
      const { phase, skip } = useGame.getState();
      if (phase === "line" || phase === "power") strokeTap(e.timeStamp);
      else if (canSkip(phase)) skip();
      // The newest finger takes over. One whose end has got lost must not keep the shot for itself.
      grab(e);
    };
    const move = (e: PointerEvent) => {
      if (held === NOBODY && e.buttons & 1) grab(e);
      if (held !== e.pointerId) return;
      const dx = e.clientX - x;
      const dy = e.clientY - y;
      x = e.clientX;
      y = e.clientY;
      const game = useGame.getState();
      if (game.phase !== "aim" || !(dx || dy)) return;
      if (game.overview) game.toggleOverview(false);
      const putting = game.club === "putter";
      if (dx) game.turn((-dx * (putting ? 0.55 : 0.8)) / Math.min(700, Math.max(320, window.innerWidth)));
      // A putt is aimed at a point, so the finger takes it to all sides. Otherwise there is only a direction and the camera.
      if (putting) game.stretch(-dy / 260);
      else live.lift = Math.min(1, Math.max(0, live.lift + dy / 260));
    };
    const up = (e: PointerEvent) => {
      if (held === e.pointerId) held = NOBODY;
    };
    const ends = ["pointerup", "pointercancel", "lostpointercapture"] as const;
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    for (const end of ends) el.addEventListener(end, up);
    // The controls lie over the scene even while they are out of sight. A press there means the scene, and the button does not hear of it.
    let passed = false;
    const over = (e: Event) => e.target instanceof Element && !!e.target.closest(`.controls ${AWAY}, .controls${AWAY}`);
    const pass = (e: PointerEvent) => {
      passed = over(e);
      if (!passed) return;
      e.stopPropagation();
      down(e);
    };
    const click = (e: MouseEvent) => {
      // One by a key has no press before it.
      if (!e.detail || !(passed || over(e))) return;
      passed = false;
      e.stopPropagation();
      e.preventDefault();
    };
    const all = el.parentElement!;
    all.addEventListener("pointerdown", pass, true);
    all.addEventListener("click", click, true);
    return () => {
      untold();
      all.removeEventListener("pointerdown", pass, true);
      all.removeEventListener("click", click, true);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      for (const end of ends) el.removeEventListener(end, up);
    };
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]") || e.ctrlKey || e.metaKey || e.altKey) return;
      const g = useGame.getState();
      // Nothing is left to be played, the keys belong to the buttons and to the long scorecard.
      if (g.phase === "done") return;
      // A held Enter would start the stroke and stop it at once.
      if (e.key === "Enter" && e.repeat) return e.preventDefault();
      const fine = e.shiftKey ? 0.002 : 0.012;
      if (e.key === "ArrowLeft") g.turn(fine);
      else if (e.key === "ArrowRight") g.turn(-fine);
      // On the green there is no other club, the same keys move the target there.
      else if (e.key === "ArrowUp") g.lie === Surf.Green ? g.stretch(fine * 2) : g.changeClub(-1);
      else if (e.key === "ArrowDown") g.lie === Surf.Green ? g.stretch(-fine * 2) : g.changeClub(1);
      else if (e.key === "Escape") g.cancelStroke();
      else if (e.key === " ") {
        e.preventDefault();
        if (e.repeat) return;
        const { step } = useTutorial.getState();
        if (step && !strikes(step)) return nextStep();
        push(document.querySelector<HTMLElement>(":is(.swing, .skip, .result .btn):not([data-away], [data-away] *)"));
        if (canSkip(g.phase)) g.skip();
        else if (g.phase === "holed") g.nextHole();
        else if (g.phase === "aim") g.startStroke();
        else strokeTap(e.timeStamp);
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  return <div className="touch" ref={area} onContextMenu={(e) => e.preventDefault()} />;
});

/** Distances pinned to points in the 3D world, moved by the camera loop. */
const Labels = memo(function Labels() {
  const { distance, shown } = useText();
  const world = useGame((s) => s.world);
  const carry = useRef<HTMLSpanElement>(null);
  // Changes while the shot is being turned, so it is written straight into the page.
  useEffect(() => {
    const put = write(carry.current!, distance, shown);
    live.labels.carry = () => put(live.guide?.carry ?? 0);
    live.labels.carry();
    return () => void (live.labels.carry = null);
  }, [distance, shown]);
  const phase = usePhase("hud");
  // The ball may be put somewhere else without a change of the phase.
  useGame((s) => s.round);
  const pin = world?.hole.pin;
  // While the ball moves nobody sees the label. As soon as it lies still the next text is known, long before it is needed.
  const rests = isAiming(phase) || phase === "travel" || phase === "intro";
  const toPin = useLast(pin && rests ? distance(dist([live.ball.x, live.ball.y], pin)) : null);
  return (
    <div className="labels" aria-hidden="true">
      <div className="label pin" ref={(el) => void (live.labels.pin = el)}>
        <span>{toPin}</span>
      </div>
      <div className="label landing" ref={(el) => void (live.labels.landing = el)}>
        <span ref={carry} />
      </div>
    </div>
  );
});

const Hud = memo(function Hud({ onPanel, waiting }: { onPanel(p: Panel): void; waiting: boolean }) {
  const { t, count, distance } = useText();
  const phase = usePhase("hud");
  const course = useGame((s) => s.course);
  const world = useGame((s) => s.world);
  const round = useGame((s) => s.round);
  const outcome = useGame((s) => s.outcome);
  const overview = useGame((s) => s.overview);
  const toggle = useGame((s) => s.toggleOverview);
  const auto = useGame((s) => s.auto);
  const skip = useGame((s) => s.skip);
  const windSpeed = useGame((s) => s.wind.speed);
  const skipMoves = useSettings((s) => s.skipMoves);
  if (!course || !world || !round) return null;
  const { hole } = world;
  const gone = phase === "pause" && (outcome === "water" || outcome === "out") ? outcome : null;
  // Lava and the clouds below an island count as water, but nobody would call them that.
  const lost = gone !== "water" ? gone : world.lavaAt(live.ball.x, live.ball.y) ? "lava" : world.beyond(live.ball.x, live.ball.y) ? "cloud" : gone;
  const skips = canSkip(phase) && !skipMoves;
  const sunk = phase === "holed" || phase === "leave" || (phase === "pause" && outcome === "holed");
  const total = toPar(round.scores, course.holes.map((h) => h.par));
  const controls = !auto && (isAiming(phase) || phase === "swing" || phase === "flight" || (phase === "pause" && outcome !== "holed"));
  if (phase === "done") return null;
  return (
    <div className="hud" inert={waiting}>
      <div className="hud-top">
        <section className="hole-card" aria-label={t("hud.hole", { n: hole.n })}>
          <strong className="hole-n">{hole.n}</strong>
          <div>
            <p className="hole-par">
              {t("hud.par", { n: hole.par })} <span>{distance(hole.length)}</span>
            </p>
            <p className="hole-now">
              {sunk
                ? count("strokes", round.scores[round.scores.length - 1])
                : t("hud.stroke", { n: round.strokes + (phase === "pause" ? 0 : 1) })}
              <b hidden={!round.scores.length}>{formatToPar(total)}</b>
            </p>
          </div>
        </section>
        <nav className="hud-nav">
          <button type="button" className="icon-btn" aria-pressed={overview} disabled={phase !== "aim"} onClick={() => toggle()} aria-label={t("hud.overview")}>
            <Icon name="map" />
          </button>
          <button type="button" className="icon-btn" onClick={() => onPanel("card")} aria-label={t("hud.card")}>
            <Icon name="card" />
          </button>
          <button type="button" className="icon-btn" onClick={() => onPanel("settings")} aria-label={t("hud.settings")}>
            <Icon name="gear" />
          </button>
          <SkyNow />
          <WindSock speed={windSpeed} />
        </nav>
      </div>
      <Counter />
      <div className="lost" role="status">
        <Lost how="water" on={lost === "water"} />
        {world.molten && <Lost how="lava" on={lost === "lava"} />}
        {world.airy && <Lost how="cloud" on={lost === "cloud"} />}
        <Lost how="out" on={lost === "out"} />
      </div>
      <Controls on={controls} />
      <button type="button" className={seen(skips, "btn plain skip")} {...away(!skips)} onClick={skip}>{t("hud.skip")}</button>
      <Sources className="on-map" czech={course.country === "CZ"} land={!!course.land?.attribution.includes("COPERNICUS")} />
    </div>
  );
});

/** What became of a ball that does not lie on the course any more, and its picture. */
const LOST = { water: "drop", lava: "flame", cloud: "cloud", out: "fence" } as const;
const Lost = memo(function Lost({ how, on }: { how: keyof typeof LOST; on: boolean }) {
  const { t } = useText();
  return (
    <div className={seen(on, "toast")} {...away(!on)}>
      <span className={how}><Icon name={LOST[how]} size={28} /></span>
      <div>
        <strong>{t(`toast.${how}`)}</strong>
        <p>{t(`toast.${how}Text`)}</p>
      </div>
    </div>
  );
});

/** Light and weather of the hole. Whoever cannot see the picture gets it in words. */
const SkyNow = memo(function SkyNow() {
  const { t, lang } = useText();
  const time = useGame((s) => timeOf(s.light));
  const kind = useGame((s) => s.weather.kind);
  const temperature = useGame((s) => s.weather.temperature);
  const degrees = temperature === null ? "" : `, ${Math.round(temperature).toLocaleString(lang)} °C`;
  const text = `${t(`daytime.${time}`)}, ${t(`weather.${kind}`).toLocaleLowerCase(lang)}${degrees}`;
  return (
    <div className="wind sky-now" role="img" aria-label={text} title={text}>
      <SkyIcon time={time} kind={kind} />
    </div>
  );
});

/** Arrow points where the wind blows as seen by the camera, the loop of the scene turns it. */
const WindSock = memo(function WindSock({ speed }: { speed: number }) {
  const { t, wind } = useText();
  return (
    <div className="wind" role="img" aria-label={t("hud.wind", { v: wind(speed) })}>
      <svg ref={(el) => void (live.labels.wind = el)} width={30} height={30} viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2.5l7 9h-4.200V21.500H9.200V11.500H5z" />
      </svg>
      <span>{wind(speed)}</span>
    </div>
  );
});

/** Seconds from one number of the counter to the next. Nobody reads faster, and each of them has to be painted. */
const COUNTS = 1 / 16;

/**
 * Counts the metres to the pin down while the ball is moving, then says how long the shot was. On the green only what is left matters.
 * All that it ever says is there from the start, one next to the other, and only one of it is shown.
 */
const Counter = memo(function Counter() {
  const { t, distance, shown } = useText();
  const phase = usePhase("hud");
  const world = useGame((s) => s.world);
  const round = useGame((s) => s.round);
  const shot = useGame((s) => s.shot);
  const lie = useGame((s) => s.lie);
  const text = useRef<HTMLElement>(null);
  const auto = useGame((s) => s.auto);
  const flies = phase === "swing" || phase === "flight";
  const moving = !auto && flies;
  const taps = auto && (phase === "tap" || flies);
  const over = !taps && !moving && !!shot && (phase === "pause" || phase === "travel");
  // Until the next stroke it waits with the number that comes first then.
  useLayoutEffect(() => {
    if (!world || taps || over) return;
    const put = write(text.current!, distance, shown);
    let last = -Infinity;
    const { pin } = world.hole;
    const count = (time: number) => {
      if (time - last < COUNTS * 1000) return;
      last = time;
      put(Math.hypot(live.ball.x - pin[0], live.ball.y - pin[1]));
    };
    count(frameTime());
    if (moving) return onFrame(({ time }) => count(time));
  }, [moving, taps, over, world, distance, shown]);

  // A holed putt began on the green, any other shot may be proud of its length.
  const green = over && (shot.left > 0 ? !!round?.ball && world?.surfaceAt(round.ball[0], round.ball[1]) === Surf.Green : lie === Surf.Green);
  const length = useLast(over ? distance(shot.length) : null);
  const left = useLast(over && shot.left > 0 ? distance(shot.left) : null);
  return (
    <div className={seen(moving || taps || over, "counter")} aria-live={moving ? "off" : "polite"} aria-hidden={!(moving || taps || over)}>
      <p hidden={!taps}>{t("hud.tap")} <strong>+1</strong></p>
      <p hidden={!over}>
        <span hidden={green}>{t("hud.shot")} <strong>{length}</strong><i /></span>
        <span hidden={!shot?.left}><strong>{left}</strong> {t("hud.toPin")}</span>
        <span hidden={!!shot?.left}>{t("hud.inCup")}</span>
      </p>
      <p hidden={taps || over}><strong ref={text}>{" "}</strong> {t("hud.toPin")}</p>
    </div>
  );
});

/** One club of the strip. Only what is different about it is drawn again. */
const ClubButton = memo(function ClubButton({ club: c, on, chosen, tip, reach }: { club: Club; on: boolean; chosen: boolean; tip: boolean; reach: string | null }) {
  const { t } = useText();
  const said = useLast(reach);
  return (
    <button
      type="button" role="radio" aria-checked={chosen} hidden={!on} className="club" onClick={() => useGame.getState().pickClub(c.id)}
      aria-label={`${t(`club.${c.id}`)}, ${said}${tip ? `, ${t("hud.tip")}` : ""}`}
    >
      <strong>{c.short}</strong>
      <span>{said}</span>
      <i hidden={!tip}><Icon name="flag" size={12} /></i>
    </button>
  );
});

/** Milliseconds after which the strip is put in order when nobody sees it any more. */
const SETTLED = 450;
/** All clubs that make sense from here, side by side, and out of sight those that do not. The strip slides, the chosen club moves to its middle. */
const ClubStrip = memo(function ClubStrip() {
  const { t, distance } = useText();
  const aiming = useGame((s) => s.phase === "aim");
  const club = useGame((s) => s.club);
  const tip = useGame((s) => s.tip);
  const lie = useGame((s) => s.lie);
  const putt = useGame((s) => s.putt);
  // Wet ground takes some of the length away.
  const theme = useGame((s) => s.course?.theme);
  const ground = groundIn(useGame((s) => s.weather.kind), theme);
  const strip = useRef<HTMLDivElement>(null);
  /** Whether the player has seen the strip as it was before. If not, the club is in its middle right away. */
  const known = useRef(false);
  useEffect(() => {
    const centre = () => {
      const el = strip.current?.querySelector<HTMLElement>("[aria-checked=true]");
      if (el) strip.current!.scrollTo({ left: el.offsetLeft - (strip.current!.clientWidth - el.offsetWidth) / 2, behavior: known.current && aiming ? "smooth" : "instant" });
      known.current = aiming;
    };
    if (aiming) return centre();
    // Nobody sees it. The place of a club can only be told once the whole page has been laid out, and a bar has begun to run.
    const later = setTimeout(centre, SETTLED);
    return () => clearTimeout(later);
  }, [club, lie, aiming]);
  const choice: readonly ClubId[] = clubChoice(lie);
  return (
    <div
      className="clubs" role="radiogroup" aria-label={t("hud.clubs")} ref={strip}
      onWheel={(e) => void (strip.current!.scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? 0 : e.deltaY)}
    >
      {CLUBS.map((c) => {
        const on = choice.includes(c.id);
        const reach = on ? distance(isPutter(c) ? putt : reachOf(c, lie, ground)) : null;
        return <ClubButton key={c.id} club={c} on={on} chosen={c.id === club} tip={c.id === tip} reach={reach} />;
      })}
    </div>
  );
});

/** What there is to be said about the controls. All of it lies in one place, and one of it is seen at most. The high ones belong to the clubs, the others to the gauges. */
const HINTS = { high: ["hud.hintAim", "hud.hintWind", "hud.hintPutt"], low: ["hud.hintLine", "hud.hintPower", "hud.hintFar"] } as const;
const Hints = memo(function Hints({ now, theme, learning }: { now: Key | null; theme?: MadeTheme; learning: boolean }) {
  const { t } = useText();
  // They come up on the first hole only.
  const first = useGame((s) => !!s.course && s.world?.hole === s.course.holes[0]);
  if (!first) return null;
  const high: Key[] = [...(theme ? [`hint.${theme}` as const] : []), ...(learning ? HINTS.high : [])];
  const low: Key[] = learning ? [...HINTS.low] : [];
  return [...high, ...low].map((key, i) => (
    <p key={key} className={seen(key === now, i < high.length ? "hint high" : "hint")} aria-hidden={key !== now}>{t(key)}</p>
  ));
});

/** Stops the needle like the area around it, and as directly. */
function useStop(button: RefObject<HTMLButtonElement | null>): void {
  useEffect(() => {
    const el = button.current!;
    const down = (e: globalThis.PointerEvent) => strokeTap(e.timeStamp);
    el.addEventListener("pointerdown", down);
    return () => el.removeEventListener("pointerdown", down);
  }, [button]);
}

/**
 * Clubs and gauges lie on top of each other in one place, and so do the two rows with the buttons below them.
 * @param on whether there is a stroke to be made or to be watched
 */
const Controls = memo(function Controls({ on }: { on: boolean }) {
  const { t, distance } = useText();
  const phase = usePhase("hud");
  const club = useGame((s) => s.club);
  const lie = useGame((s) => s.lie);
  const sway = useGame((s) => s.sway);
  const length = useGame((s) => s.putt);
  const near = useGame((s) => s.mark <= POWER_MAX);
  const round = useGame((s) => s.round)!;
  /** Courses with a trick of their own explain it before the first stroke. */
  const theme = useGame((s) => (s.course?.series ? (s.course.theme as MadeTheme) : undefined));
  const guided = useTutorial((s) => s.step !== null);
  /** How the controls work is explained in the first rounds only. */
  const learning = useGame((s) => s.learning);
  const { startStroke, cancelStroke } = useGame.getState();
  /** The button that begins the stroke and strikes, and the longer one in between that stops the line. */
  const strike = useRef<HTMLButtonElement>(null);
  const lock = useRef<HTMLButtonElement>(null);
  useStop(strike);
  useStop(lock);
  const c = clubById(club);
  const putt = isPutter(c);
  const zone = zoneOf(sway);
  const share = Math.round(liePower(c, lie) * 100);
  const reach = putt
    ? t("hud.putt", { d: distance(length) })
    : share === 100 ? t("hud.fullShot") : t("hud.lessShot", { n: share });
  const aiming = phase === "aim";
  const running = phase === "line" || phase === "power";
  const locked = phase === "locked";
  const choosing = phase === "line" || locked;
  /** The stroke is on its way. The button has done its work and stays pushed in until the ball takes over. */
  const struck = on && !aiming && !running && !locked;
  /** Whatever is not seen is ready for its next turn, so it has nothing to do when that comes. */
  const fresh = aiming || !on;
  // To the player both buttons are one, so the keys stay with it.
  useLayoutEffect(() => {
    const [from, to] = choosing ? [strike, lock] : [lock, strike];
    if (document.activeElement === from.current) to.current!.focus({ preventScroll: true });
  }, [choosing]);
  const hint: Key | null = guided || round.scores.length > 0 ? null
    : aiming && !putt && !round.strokes && theme ? `hint.${theme}`
    : !learning ? null
    : aiming && putt ? "hud.hintPutt"
    : round.strokes > 1 ? null
    : phase === "line" ? "hud.hintLine" : phase === "power" ? (near ? "hud.hintPower" : "hud.hintFar")
    : aiming ? (round.strokes ? "hud.hintWind" : "hud.hintAim") : null;
  return (
    <div className={seen(on, struck ? "controls idle" : "controls")} {...away(!on || struck)}>
      <Hints now={hint} theme={theme} learning={learning} />
      <div className="slot">
        <div className={seen(fresh, "pane")} {...away(!fresh)}><ClubStrip /></div>
        <div className={seen(choosing, "pane")} {...away(!choosing)}><SwayGauge /></div>
        <div className={seen(!fresh && !choosing, "pane")} {...away(fresh || choosing)}><PowerGauge /></div>
      </div>
      <div className="controls-rows">
        <div className={seen(!choosing, "controls-row")} {...away(choosing)}>
          <div className="club-panel" aria-live="polite">
            <strong>{fresh || phase === "line" ? t(`club.${club}`) : t(zoneKey(zone, putt))}</strong>
            <span>{fresh || phase === "line" ? `${t(`lie.${SURFACE_KEYS[lie]}` as Key)}, ${reach}` : zone === "perfect" ? t("hud.locked") : t("hud.offLine", { n: offPercent(sway) })}</span>
          </div>
          <button
            ref={strike} type="button" className={`btn swing ${fresh ? "" : "stop"} ${struck ? "held" : ""}`} aria-disabled={struck}
            onClick={(e) => (aiming ? startStroke() : e.detail === 0 && strokeTap(e.timeStamp))}
          >
            {t(fresh ? "hud.swing" : "hud.hit")}
          </button>
        </div>
        <div className={seen(choosing, "controls-row")} {...away(!choosing)}>
          <button type="button" className="club-panel cancel" disabled={locked} onClick={cancelStroke} aria-label={t("hud.cancel")}>
            <Icon name="back" />
          </button>
          <button
            ref={lock} type="button" className={`btn swing stop long ${locked ? "held" : ""}`} aria-disabled={locked}
            onClick={(e) => e.detail === 0 && strokeTap(e.timeStamp)}
          >
            {t(locked ? "hud.locked" : "hud.lock")}
          </button>
        </div>
      </div>
    </div>
  );
});

/** What there may be a sign for. */
const FEATS = (["ace", "albatross", "eagle"] as const).filter(isFeat);
/** Big sign for a hole in one, an albatross or an eagle. Letters jump in one after another. */
const Feat = memo(function Feat({ text, on }: { text: string; on: boolean }) {
  let n = 0;
  return (
    <div className={seen(on, "feat")} aria-hidden="true">
      {text.split(" ").map((word, i) => (
        <span key={i}>
          {[...word].map((c, k) => <b key={k} style={{ animationDelay: `${0.12 + n++ * 0.06}s` }}>{c}</b>)}
        </span>
      ))}
    </div>
  );
});

/** What became of the hole. It is written as soon as the ball is in the cup and seen once everybody has watched it fall. */
const HoleResult = memo(function HoleResult() {
  const { t, count } = useText();
  const course = useGame((s) => s.course);
  const round = useGame((s) => s.round);
  const next = useGame((s) => s.nextHole);
  const on = usePhase("result") === "holed";
  const signed = usePhase("feat");
  if (!course || !round) return null;
  const n = Math.max(1, round.scores.length);
  const { par } = course.holes[n - 1];
  const strokes = round.scores[n - 1] ?? par;
  const key = scoreKey(strokes, par);
  const last = n === course.holes.length;
  return (
    <>
      {FEATS.map((feat) => <Feat key={feat} text={t(`score.${feat}`)} on={feat === key && signed === "holed"} />)}
      <div aria-live="polite">
        <section className={seen(on, "result")} {...away(!on)}>
          <h2>{t(`score.${key}`, { d: strokes - par })}</h2>
          <p className="result-line">{t("result.line", { strokes: count("strokes", strokes), par })}</p>
          <div className="result-progress">
            <progress className="bar" value={n} max={course.holes.length} aria-label={t("home.progress", { n, total: course.holes.length })} />
            <span>{t("result.total", { total: formatToPar(toPar(round.scores, course.holes.map((h) => h.par))) })}</span>
          </div>
          <button type="button" className="btn wide" onClick={next}>
            {t(last ? "result.finish" : "result.next")}
          </button>
        </section>
      </div>
    </>
  );
});

/** Milliseconds until a new achievement is shown after another one or after the result of the hole, and how long it stays. */
const PRAISE = { gap: 450, stay: 3200 };
/**
 * Tells of new achievements, one after the other, and only while the result of a hole is on the screen. What nobody has
 * waited for comes after the next hole. Like everything else it is on the page from the start.
 */
const Praise = memo(function Praise() {
  const { t } = useText();
  const over = useIsPhase("feat", "holed");
  const drawn = useGame((s) => s.drawn);
  const more = useNews((s) => s.waiting.length > 0);
  const [id, setId] = useState<AwardId>("par");
  const [on, setOn] = useState(false);
  const now = over && drawn;
  useEffect(() => {
    if (!now) return setOn(false);
    if (!on && !more) return;
    const timer = setTimeout(() => {
      if (on) return setOn(false);
      const [next, ...waiting] = useNews.getState().waiting;
      useNews.setState({ waiting });
      setId(next);
      setOn(true);
      sound.award();
    }, on ? PRAISE.stay : PRAISE.gap);
    return () => clearTimeout(timer);
  }, [now, on, more]);
  return (
    <div className="lost" role="status">
      <div className={seen(on, "praise")} {...away(!on)}>
        <AwardIcon id={id} tier={AWARDS.find((a) => a.id === id)!.tier} size={46} />
        <p><small>{t("awards.new")}</small><strong>{t(`award.${id}`)}</strong></p>
      </div>
    </div>
  );
});

const NONE: readonly AwardId[] = [];
/** The end of the round. It is on the page from the start like everything else, but it needs no layer: nobody plays any more when it comes. */
const RoundResult = memo(function RoundResult({ onLeave }: { onLeave(): void }) {
  const { t, lang } = useText();
  const on = useIsPhase("page", "done");
  const course = useGame((s) => s.course);
  const round = useWhile(on, (s) => s.round);
  const newBest = useGame((s) => s.newBest);
  // Nobody pays for the list before somebody looks at it.
  const won = useNews((s) => (on ? s.round : NONE));
  const restart = useGame((s) => s.restart);
  if (!course || !round) return null;
  const pars = course.holes.map((h) => h.par);
  const total = round.scores.reduce((a, b) => a + b, 0);
  return (
    <section className={on ? "round-result" : "round-result gone"} aria-label={t("done.title")}>
      <div className="round-inner">
        <header>
          <div>
            <h2>{t("done.title")}</h2>
            <p>{titleOf(course, lang)}</p>
          </div>
          <p className="big-score">
            <strong>{total}</strong>
            <span>{formatToPar(toPar(round.scores, pars))}</span>
          </p>
        </header>
        <p className={newBest ? "best-line new" : "best-line"}>
          <Icon name="trophy" size={22} />
          {newBest ? t("done.best") : t("done.previous", { n: loadBest()[course.id]?.strokes ?? total })}
        </p>
        <RoundAwards ids={won} />
        <Scorecard holes={course.holes} scores={round.scores} brief />
        <div className="round-actions">
          <button type="button" className="btn" onClick={restart}>{t("done.again")}</button>
          <button type="button" className="btn plain" onClick={onLeave}>{t("done.home")}</button>
        </div>
        <p className="round-credit">© OpenStreetMap</p>
      </div>
    </section>
  );
});
