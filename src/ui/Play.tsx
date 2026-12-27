"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { memo, useEffect, useRef, useState, type PointerEvent } from "react";
import { clubById, clubChoice, isPutter, liePower } from "@/game/clubs";
import type { MadeTheme } from "@/game/course/types";
import { timeOf } from "@/game/daylight";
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
import { groundIn } from "@/game/weather";
import { useText, type Key } from "@/i18n";
import { pathOf } from "@/lib/address";
import { titleOf } from "@/lib/courses";
import { WEBKIT } from "@/lib/engine";
import { INSIDE, show } from "@/lib/inside";
import { keepCourse } from "@/lib/pwa";
import { useSettings } from "@/lib/settings";
import { loadBest, type Lang } from "@/lib/storage";
import { useWardrobe } from "@/lib/wardrobe";
import { hasWebGL } from "@/lib/webgl";
import { Icon } from "./Icon";
import { offPercent, PowerGauge, strokeTap, SwayGauge, zoneKey } from "./Meter";
import { push } from "./Press";
import { Scorecard } from "./Scorecard";
import { Settings, Sources } from "./Settings";
import { Sheet } from "./Sheet";
import { SkyIcon } from "./SkyIcon";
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
  const phase = useGame((s) => s.phase);
  const error = useGame((s) => s.error);
  const course = useGame((s) => s.course);
  const round = useGame((s) => s.round);
  const restart = useGame((s) => s.restart);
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
  const loaded = course?.id;
  useEffect(() => {
    if (loaded) keepCourse(loaded);
  }, [loaded]);

  // From the settings the tutorial can be started.
  useEffect(() => {
    if (panel === "settings") readyTutorial();
  }, [panel]);

  const waiting = phase === "loading" || (!drawn && !curtain);
  /** The loading screen stays until the game has opened up all over it. */
  const [opening, setOpening] = useState(true);
  useEffect(() => {
    if (waiting) return setOpening(true);
    const gone = setTimeout(() => setOpening(false), OPENING);
    return () => clearTimeout(gone);
  }, [waiting]);

  const leave = () => router.push(pathOf(lang));
  if (!webgl) return <Notice text={t("error.webgl")} action={t("done.home")} onAction={leave} />;
  if (error) return <Notice text={t("error.title")} action={t("error.retry")} onAction={() => void open(courseId)} />;

  return (
    <>
      {(waiting || opening) && <Loading />}
      <main className={waiting ? "play waiting" : opening ? "play opening" : "play"} data-phase={phase}>
        <div className="canvas">
          <GameCanvas paused={panel !== null} />
        </div>
        <div className={curtain ? "curtain closed" : "curtain"} />
        <Touch />
        <Labels />
        {!waiting && (
          <>
            <Hud onPanel={setPanel} />
            <Tutorial opened={panel !== null} />
          </>
        )}
        {PuttDebug && <PuttDebug />}
        {phase === "holed" && <HoleResult />}
        {phase === "done" && <RoundResult onLeave={leave} />}
        {panel === "card" && course && round && (
          <Sheet title={t("card.title")} onClose={() => setPanel(null)}>
            <p className="sheet-sub">{titleOf(course, lang)}</p>
            <Scorecard holes={course.holes} scores={round.scores} current={round.scores.length + 1} />
          </Sheet>
        )}
        {panel === "settings" && (
          <Settings
            onClose={() => setPanel(null)} onLeave={leave}
            onRestart={() => {
              setPanel(null);
              restart();
            }}
            onTutorial={() => {
              setPanel(null);
              startTutorial();
            }}
          />
        )}
      </main>
    </>
  );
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

/**
 * Whole screen is the controller: drag to aim, tap to lock the direction and the power or to skip the fly-over.
 * Whatever a press does first, it can go on as a drag, so the shot turns with the very first move of the finger.
 */
const Touch = memo(function Touch() {
  /** The finger that holds the shot and where it was last. */
  const held = useRef({ id: NOBODY, x: 0, y: 0 });
  const area = useRef<HTMLDivElement>(null);
  const grab = (e: Pick<globalThis.PointerEvent, "pointerId" | "clientX" | "clientY">) => {
    Object.assign(held.current, { id: e.pointerId, x: e.clientX, y: e.clientY });
    try {
      area.current?.setPointerCapture(e.pointerId);
    } catch {
      // The finger is gone already. Its last move has still been seen.
    }
  };
  // Listens on the area itself and not through React: a needle has to stop before anything else happens.
  useEffect(() => {
    const el = area.current!;
    const down = (e: globalThis.PointerEvent) => {
      if (e.button > 0) return;
      const { phase, skip } = useGame.getState();
      if (phase === "line" || phase === "power") strokeTap(e.timeStamp);
      else if (canSkip(phase)) skip();
      // The newest finger takes over. One whose end has got lost must not keep the shot for itself.
      grab(e);
    };
    el.addEventListener("pointerdown", down);
    return () => el.removeEventListener("pointerdown", down);
  }, []);
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const h = held.current;
    if (h.id === NOBODY && e.buttons & 1) grab(e);
    if (h.id !== e.pointerId) return;
    const [dx, dy] = [e.clientX - h.x, e.clientY - h.y];
    h.x = e.clientX;
    h.y = e.clientY;
    const { phase, club, turn, stretch, overview, toggleOverview } = useGame.getState();
    if (phase !== "aim" || !(dx || dy)) return;
    if (overview) toggleOverview(false);
    const putting = club === "putter";
    const per = (putting ? 0.55 : 0.8) / Math.min(700, Math.max(320, window.innerWidth));
    if (dx) turn(-dx * per);
    // A putt is aimed at a point, so the finger takes it to all sides. Otherwise there is only a direction and the camera.
    if (putting) stretch(-dy / 260);
    else live.lift = Math.min(1, Math.max(0, live.lift + dy / 260));
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (held.current.id === e.pointerId) held.current.id = NOBODY;
  };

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
        push(document.querySelector<HTMLElement>(".swing, .skip, .result .btn"));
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

  return <div className="touch" ref={area} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onContextMenu={(e) => e.preventDefault()} />;
});

/** Distances pinned to points in the 3D world, moved by the camera loop. */
const Labels = memo(function Labels() {
  const { distance } = useText();
  const world = useGame((s) => s.world);
  const carry = useRef<HTMLSpanElement>(null);
  // Changes while the shot is being turned, so it is written straight into the page.
  useEffect(() => {
    live.labels.carry = () => {
      const now = distance(live.guide?.carry ?? 0);
      if (carry.current && carry.current.textContent !== now) carry.current.textContent = now;
    };
    live.labels.carry();
    return () => void (live.labels.carry = null);
  }, [distance]);
  const phase = useGame((s) => s.phase);
  // The ball may be put somewhere else without a change of the phase.
  useGame((s) => s.round);
  const pin = world?.hole.pin;
  const toPin = pin && isAiming(phase) ? dist([live.ball.x, live.ball.y], pin) : 0;
  return (
    <div className="labels" aria-hidden="true">
      <div className="label pin" ref={(el) => void (live.labels.pin = el)}>
        <span>{distance(toPin)}</span>
      </div>
      <div className="label landing" ref={(el) => void (live.labels.landing = el)}>
        <span ref={carry} />
      </div>
    </div>
  );
});

const Hud = memo(function Hud({ onPanel }: { onPanel(p: Panel): void }) {
  const { t, count, distance } = useText();
  const phase = useGame((s) => s.phase);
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
  const sunk = phase === "holed" || phase === "leave" || (phase === "pause" && outcome === "holed");
  const total = toPar(round.scores, course.holes.map((h) => h.par));
  const controls = !auto && (isAiming(phase) || phase === "swing" || phase === "flight" || (phase === "pause" && outcome !== "holed"));
  if (phase === "done") return null;
  return (
    <div className="hud">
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
              {round.scores.length > 0 && <b>{formatToPar(total)}</b>}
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
      {phase === "pause" && (outcome === "water" || outcome === "out") && (
        <div className="toast" role="status">
          <span className={outcome}><Icon name={outcome === "water" ? "drop" : "fence"} size={28} /></span>
          <div>
            <strong>{t(outcome === "water" ? "toast.water" : "toast.out")}</strong>
            <p>{t(outcome === "water" ? "toast.waterText" : "toast.outText")}</p>
          </div>
        </div>
      )}
      {canSkip(phase) && !skipMoves && <button type="button" className="btn plain skip" onClick={skip}>{t("hud.skip")}</button>}
      {controls && <Controls />}
      <Sources className="on-map" czech={course.country === "CZ"} land={!!course.land?.attribution.includes("COPERNICUS")} />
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

/** Counts the metres to the pin down while the ball is moving, then says how long the shot was. On the green only what is left matters. */
const Counter = memo(function Counter() {
  const { t, distance } = useText();
  const phase = useGame((s) => s.phase);
  const world = useGame((s) => s.world);
  const round = useGame((s) => s.round);
  const shot = useGame((s) => s.shot);
  const lie = useGame((s) => s.lie);
  const text = useRef<HTMLElement>(null);
  const auto = useGame((s) => s.auto);
  const moving = !auto && (phase === "swing" || phase === "flight");
  useEffect(() => {
    if (!moving || !world) return;
    let raf = 0;
    const loop = () => {
      const el = text.current;
      const now = distance(dist([live.ball.x, live.ball.y], world.hole.pin));
      if (el && el.textContent !== now) el.textContent = now;
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [moving, world, distance]);

  if (auto && (phase === "tap" || phase === "swing" || phase === "flight")) return <p className="counter" role="status">{t("hud.tap")} <strong>+1</strong></p>;
  if (moving)
    return (
      <p className="counter">
        <strong ref={text} /> {t("hud.toPin")}
      </p>
    );
  if (!shot || (phase !== "pause" && phase !== "travel")) return null;
  // A holed putt began on the green, any other shot may be proud of its length.
  const green = shot.left > 0 ? !!round?.ball && world?.surfaceAt(round.ball[0], round.ball[1]) === Surf.Green : lie === Surf.Green;
  return (
    <p className="counter" role="status">
      {!green && <>{t("hud.shot")} <strong>{distance(shot.length)}</strong><i /></>}
      {shot.left > 0 ? <><strong>{distance(shot.left)}</strong> {t("hud.toPin")}</> : t("hud.inCup")}
    </p>
  );
});

/** All clubs that make sense from here, side by side. The strip slides, the chosen club moves to its middle. */
function ClubStrip() {
  const { t, distance } = useText();
  const club = useGame((s) => s.club);
  const tip = useGame((s) => s.tip);
  const lie = useGame((s) => s.lie);
  const putt = useGame((s) => s.putt);
  const pick = useGame((s) => s.pickClub);
  // Wet ground takes some of the length away.
  const theme = useGame((s) => s.course?.theme);
  const ground = groundIn(useGame((s) => s.weather.kind), theme);
  const strip = useRef<HTMLDivElement>(null);
  const drawn = useRef(false);
  useEffect(() => {
    const el = strip.current?.querySelector<HTMLElement>("[aria-checked=true]");
    if (el) strip.current!.scrollTo({ left: el.offsetLeft - (strip.current!.clientWidth - el.offsetWidth) / 2, behavior: drawn.current ? "smooth" : "instant" });
    drawn.current = true;
  }, [club, lie]);
  return (
    <div
      className="clubs" role="radiogroup" aria-label={t("hud.clubs")} ref={strip}
      onWheel={(e) => void (strip.current!.scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? 0 : e.deltaY)}
    >
      {clubChoice(lie).map((id) => {
        const c = clubById(id);
        const reach = isPutter(c) ? putt : reachOf(c, lie, ground);
        return (
          <button
            key={id} type="button" role="radio" aria-checked={id === club} className="club" onClick={() => pick(id)}
            aria-label={`${t(`club.${id}`)}, ${distance(reach)}${id === tip ? `, ${t("hud.tip")}` : ""}`}
          >
            <strong>{c.short}</strong>
            <span>{distance(reach)}</span>
            {id === tip && <Icon name="flag" size={12} />}
          </button>
        );
      })}
    </div>
  );
}

const Controls = memo(function Controls() {
  const { t, distance } = useText();
  const phase = useGame((s) => s.phase);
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
  /** Stops the needle like the area around it, and as directly. */
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = button.current!;
    const down = (e: globalThis.PointerEvent) => strokeTap(e.timeStamp);
    el.addEventListener("pointerdown", down);
    return () => el.removeEventListener("pointerdown", down);
  }, []);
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
  /** The button has done its work and stays pushed in, until the gauge or the ball takes over. */
  const held = locked || phase === "swing";
  const choosing = phase === "line" || locked;
  const hint: Key | null = guided || round.scores.length > 0 ? null
    : aiming && !putt && !round.strokes && theme ? `hint.${theme}`
    : !learning ? null
    : aiming && putt ? "hud.hintPutt"
    : round.strokes > 1 ? null
    : phase === "line" ? "hud.hintLine" : phase === "power" ? (near ? "hud.hintPower" : "hud.hintFar")
    : aiming ? (round.strokes ? "hud.hintWind" : "hud.hintAim") : null;
  return (
    <div className={`controls ${aiming || running || locked ? "" : "idle"}`}>
      {hint && <p className="hint">{t(hint)}</p>}
      <div className="slot">{aiming ? <ClubStrip /> : choosing ? <SwayGauge /> : <PowerGauge />}</div>
      <div className="controls-row">
        {choosing ? (
          <button type="button" className="club-panel cancel" disabled={locked} onClick={cancelStroke} aria-label={t("hud.cancel")}>
            <Icon name="back" />
          </button>
        ) : (
          <div className="club-panel" aria-live="polite">
            {phase === "power" ? <strong>{t(zoneKey(zone, putt))}</strong> : <strong>{t(`club.${club}`)}</strong>}
            <span>{phase === "power" ? (zone === "perfect" ? t("hud.locked") : t("hud.offLine", { n: offPercent(sway) })) : `${t(`lie.${SURFACE_KEYS[lie]}` as Key)}, ${reach}`}</span>
          </div>
        )}
        <button
          ref={button} type="button" className={`btn swing ${running || held ? "stop" : ""} ${choosing ? "long" : ""} ${held ? "held" : ""}`}
          disabled={!aiming && !running && !held} aria-disabled={held}
          onClick={(e) => (aiming ? startStroke() : e.detail === 0 && strokeTap(e.timeStamp))}
        >
          {t(locked ? "hud.locked" : phase === "line" ? "hud.lock" : phase === "power" || held ? "hud.hit" : "hud.swing")}
        </button>
      </div>
    </div>
  );
});

/** Big sign for a hole in one, an albatross or an eagle. Letters jump in one after another. */
function Feat({ text }: { text: string }) {
  let n = 0;
  return (
    <div className="feat" aria-hidden="true">
      {text.split(" ").map((word, i) => (
        <span key={i}>
          {[...word].map((c, k) => <b key={k} style={{ animationDelay: `${0.12 + n++ * 0.06}s` }}>{c}</b>)}
        </span>
      ))}
    </div>
  );
}

function HoleResult() {
  const { t, count } = useText();
  const course = useGame((s) => s.course)!;
  const round = useGame((s) => s.round)!;
  const next = useGame((s) => s.nextHole);
  const n = round.scores.length;
  const strokes = round.scores[n - 1];
  const { par } = course.holes[n - 1];
  const key = scoreKey(strokes, par);
  const last = n === course.holes.length;
  const feat = isFeat(key);
  return (
    <>
      {feat && <Feat text={t(`score.${key}`)} />}
      <section className="result" aria-live="polite">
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
    </>
  );
}

function RoundResult({ onLeave }: { onLeave(): void }) {
  const { t, lang } = useText();
  const course = useGame((s) => s.course)!;
  const round = useGame((s) => s.round)!;
  const newBest = useGame((s) => s.newBest);
  const restart = useGame((s) => s.restart);
  const pars = course.holes.map((h) => h.par);
  const total = round.scores.reduce((a, b) => a + b, 0);
  return (
    <section className="round-result" aria-label={t("done.title")}>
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
        <Scorecard holes={course.holes} scores={round.scores} brief />
        <div className="round-actions">
          <button type="button" className="btn" onClick={restart}>{t("done.again")}</button>
          <button type="button" className="btn plain" onClick={onLeave}>{t("done.home")}</button>
        </div>
        <p className="round-credit">© OpenStreetMap</p>
      </div>
    </section>
  );
}
