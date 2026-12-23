"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { clubById, clubChoice, isPutter, liePower, putterRange, reachOf } from "@/game/clubs";
import { dist } from "@/game/geom";
import { live } from "@/game/live";
import { formatToPar, isFeat, scoreKey, toPar } from "@/game/rules";
import { canSkip, isAiming, useGame } from "@/game/store";
import { zoneOf } from "@/game/stroke";
import { Surf, SURFACE_KEYS } from "@/game/surface";
import { useText, type Key } from "@/i18n";
import { useSettings } from "@/lib/settings";
import { loadBest } from "@/lib/storage";
import { hasWebGL } from "@/lib/webgl";
import { Icon } from "./Icon";
import { PowerGauge, strokeTap, SwayGauge, zoneKey } from "./Meter";
import { Panel } from "./Panel";
import { push } from "./Press";
import { Progress } from "./Progress";
import { Scorecard } from "./Scorecard";
import { Credit, Settings } from "./Settings";
import { Sheet } from "./Sheet";

const GameCanvas = dynamic(() => import("@/scene/GameCanvas").then((m) => m.GameCanvas), { ssr: false });

if (process.env.NODE_ENV !== "production" && typeof window !== "undefined")
  Object.assign(window, {
    golfingers: {
      game: useGame, live,
      portrait: async (...a: Parameters<typeof import("@/scene/portrait").portrait>) => (await import("@/scene/portrait")).portrait(...a),
    },
  });

type Open = "card" | "settings" | null;

export function Play({ courseId }: { courseId: string }) {
  const { t, lang } = useText();
  const router = useRouter();
  const init = useSettings((s) => s.init);
  const open = useGame((s) => s.open);
  const close = useGame((s) => s.close);
  const phase = useGame((s) => s.phase);
  const error = useGame((s) => s.error);
  const course = useGame((s) => s.course);
  const round = useGame((s) => s.round);
  const restart = useGame((s) => s.restart);
  const curtain = useGame((s) => s.curtain);
  const [panel, setPanel] = useState<Open>(null);
  const [webgl, setWebgl] = useState(true);

  useEffect(() => {
    init();
    setWebgl(hasWebGL());
    void open(courseId);
    return close;
  }, [courseId, init, open, close]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const leave = () => router.push("/");
  if (!webgl) return <Notice text={t("error.webgl")} action={t("done.home")} onAction={leave} />;
  if (error) return <Notice text={t("error.title")} action={t("error.retry")} onAction={() => void open(courseId)} />;

  return (
    <main className="play" data-phase={phase}>
      <div className="canvas">
        <GameCanvas paused={panel !== null || phase === "done"} />
      </div>
      <div className={curtain ? "curtain closed" : "curtain"} />
      <Touch />
      <Labels />
      {phase === "loading" ? <Loading /> : <Hud onPanel={setPanel} />}
      {phase === "holed" && <HoleResult />}
      {phase === "done" && <RoundResult onLeave={leave} />}
      {panel === "card" && course && round && (
        <Sheet title={t("card.title")} sub={course.name} tone="cyan" art={<Icon name="card" size={52} stroke={1.9} />} onClose={() => setPanel(null)}>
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
        />
      )}
    </main>
  );
}

function Notice({ text, action, onAction }: { text: string; action: string; onAction(): void }) {
  return (
    <main className="notice">
      <Image src="/img/golfer-shrug.webp" alt="" width={240} height={300} loading="eager" />
      <h1>{text}</h1>
      <button type="button" className="btn" onClick={onAction}>{action}</button>
    </main>
  );
}

function Loading() {
  const { t } = useText();
  return (
    <div className="loading" role="status">
      <p>{t("loading")}</p>
      <div className="loading-way"><i /><span /></div>
    </div>
  );
}

/** Whole screen is the controller: drag to aim, tap to lock the direction and the power or to skip the fly-over. */
function Touch() {
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const down = (e: PointerEvent<HTMLDivElement>) => {
    const { phase, skip } = useGame.getState();
    if (phase === "line" || phase === "power") return strokeTap();
    if (canSkip(phase)) return skip();
    if (phase !== "aim" || drag.current) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const { club, turn, overview, toggleOverview } = useGame.getState();
    if (overview) toggleOverview(false);
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    const per = (club === "putter" ? 0.55 : 0.8) / Math.min(700, Math.max(320, window.innerWidth));
    if (dx) turn(-dx * per);
    live.lift = Math.min(1, Math.max(0, live.lift + dy / 260));
    d.x = e.clientX;
    d.y = e.clientY;
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]") || e.ctrlKey || e.metaKey || e.altKey) return;
      const g = useGame.getState();
      // A held Enter would start the stroke and stop it at once.
      if (e.key === "Enter" && e.repeat) return e.preventDefault();
      const fine = e.shiftKey ? 0.002 : 0.012;
      if (e.key === "ArrowLeft") g.turn(fine);
      else if (e.key === "ArrowRight") g.turn(-fine);
      else if (e.key === "ArrowUp") g.changeClub(-1);
      else if (e.key === "ArrowDown") g.changeClub(1);
      else if (e.key === "Escape") g.cancelStroke();
      else if (e.key === " ") {
        e.preventDefault();
        if (e.repeat) return;
        push(document.querySelector<HTMLElement>(".swing, .skip, .result .btn"));
        if (canSkip(g.phase)) g.skip();
        else if (g.phase === "holed") g.nextHole();
        else if (g.phase === "aim") g.startStroke();
        else strokeTap();
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  return <div className="touch" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />;
}

/** Distances pinned to points in the 3D world, moved by the camera loop. */
function Labels() {
  const { distance } = useText();
  const world = useGame((s) => s.world);
  const guide = useGame((s) => s.guide);
  const phase = useGame((s) => s.phase);
  const pin = world?.hole.pin;
  const toPin = pin && isAiming(phase) ? dist([live.ball.x, live.ball.y], pin) : 0;
  return (
    <div className="labels" aria-hidden="true">
      <div className="label pin" ref={(el) => void (live.labels.pin = el)}>
        <span>{distance(toPin)}</span>
      </div>
      <div className="label landing" ref={(el) => void (live.labels.landing = el)}>
        <span>{distance(guide?.carry ?? 0)}</span>
      </div>
    </div>
  );
}

function Hud({ onPanel }: { onPanel(p: Open): void }) {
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
  if (!course || !world || !round) return null;
  const { hole } = world;
  const sunk = phase === "holed" || phase === "leave" || (phase === "pause" && outcome === "holed");
  const total = toPar(round.scores, course.holes.map((h) => h.par));
  const controls = !auto && (isAiming(phase) || phase === "swing" || phase === "flight" || (phase === "pause" && outcome !== "holed"));
  if (phase === "done") return <div className="hud"><Credit className="on-map" /></div>;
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
            </p>
          </div>
          {round.scores.length > 0 && <b className="hole-total">{formatToPar(total)}</b>}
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
          <WindSock speed={world.wind.speed} />
        </nav>
      </div>
      <Counter />
      {phase === "pause" && (outcome === "water" || outcome === "out") && (
        <div className="toast" role="status">
          <span className={outcome}><Icon name={outcome === "water" ? "drop" : "fence"} size={34} /></span>
          <div>
            <strong>{t(outcome === "water" ? "toast.water" : "toast.out")}</strong>
            <p>{t(outcome === "water" ? "toast.waterText" : "toast.outText")}</p>
          </div>
        </div>
      )}
      {canSkip(phase) && <button type="button" className="btn plain skip" onClick={skip}>{t("hud.skip")}</button>}
      {controls && <Controls />}
      <Credit className="on-map" />
    </div>
  );
}

/** Arrow points where the wind blows as seen by the camera, the loop of the scene turns it. */
function WindSock({ speed }: { speed: number }) {
  const { t, wind } = useText();
  return (
    <div className="wind" role="img" aria-label={t("hud.wind", { v: wind(speed) })}>
      <i ref={(el) => void (live.labels.wind = el)}><Icon name="wind" size={20} stroke={3.6} /></i>
      <span>{wind(speed)}</span>
    </div>
  );
}

/**
 * Counts the metres to the pin down while the ball is moving, then says how long the shot was and what is left.
 * On the green only what is left matters.
 */
function Counter() {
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
}

/** All clubs that make sense from here, side by side. The strip slides, the chosen club moves to its middle. */
function ClubStrip() {
  const { t, distance } = useText();
  const club = useGame((s) => s.club);
  const tip = useGame((s) => s.tip);
  const lie = useGame((s) => s.lie);
  const world = useGame((s) => s.world)!;
  const pick = useGame((s) => s.pickClub);
  const strip = useRef<HTMLDivElement>(null);
  const drawn = useRef(false);
  useEffect(() => {
    const box = strip.current;
    const el = box?.querySelector<HTMLElement>("[aria-checked=true]");
    if (box && el) box.scrollTo({ left: el.offsetLeft - box.offsetLeft - (box.clientWidth - el.offsetWidth) / 2, behavior: drawn.current ? "smooth" : "instant" });
    drawn.current = true;
  }, [club, lie]);
  return (
    <div
      className="clubs" role="radiogroup" aria-label={t("hud.clubs")} ref={strip}
      onWheel={(e) => void (strip.current!.scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? 0 : e.deltaY)}
    >
      {clubChoice(lie).map((id) => {
        const c = clubById(id);
        const reach = isPutter(c) ? putterRange(dist([live.ball.x, live.ball.y], world.hole.pin)) : reachOf(c, lie);
        return (
          <button
            key={id} type="button" role="radio" aria-checked={id === club} className="club" onClick={() => pick(id)}
            aria-label={`${t(`club.${id}`)}, ${distance(reach)}${id === tip ? `, ${t("hud.tip")}` : ""}`}
          >
            <strong>{c.short}</strong>
            <span>{distance(reach)}</span>
            {id === tip && <Icon name="flag" size={12} stroke={3} />}
          </button>
        );
      })}
    </div>
  );
}

function Controls() {
  const { t, distance } = useText();
  const phase = useGame((s) => s.phase);
  const club = useGame((s) => s.club);
  const lie = useGame((s) => s.lie);
  const sway = useGame((s) => s.sway);
  const world = useGame((s) => s.world)!;
  const round = useGame((s) => s.round)!;
  const { startStroke, cancelStroke } = useGame.getState();
  const c = clubById(club);
  const putt = isPutter(c);
  const share = Math.round(liePower(c, lie) * 100);
  const reach = putt
    ? t("hud.putt", { d: distance(putterRange(dist([live.ball.x, live.ball.y], world.hole.pin))) })
    : share === 100 ? t("hud.fullShot") : t("hud.lessShot", { n: share });
  const aiming = phase === "aim";
  const running = phase === "line" || phase === "power";
  const locked = phase === "locked";
  /** The button has done its work and stays pushed in, until the gauge or the ball takes over. */
  const held = locked || phase === "swing";
  const choosing = phase === "line" || locked;
  const hint: Key | null = round.scores.length > 0 ? null
    : aiming && putt ? "hud.hintPutt"
    : round.strokes > 1 ? null
    : phase === "line" ? "hud.hintLine" : phase === "power" ? "hud.hintPower"
    : aiming ? (round.strokes ? "hud.hintWind" : "hud.hintAim") : null;
  return (
    <div className={`controls ${aiming || running || locked ? "" : "idle"}`}>
      {hint && <p className="hint">{t(hint)}</p>}
      <div className="slot">{aiming ? <ClubStrip /> : choosing ? <SwayGauge /> : <PowerGauge />}</div>
      <div className="controls-row">
        {choosing ? (
          <button type="button" className="club-panel cancel" disabled={locked} onClick={cancelStroke} aria-label={t("hud.cancel")}>
            <Icon name="back" size={28} stroke={3.2} />
          </button>
        ) : (
          <div className="club-panel" aria-live="polite">
            {phase === "power" ? <strong>{t(zoneKey(zoneOf(sway), putt))}</strong> : <strong>{t(`club.${club}`)}</strong>}
            <span>{phase === "power" ? t("hud.locked") : `${t(`lie.${SURFACE_KEYS[lie]}` as Key)}, ${reach}`}</span>
          </div>
        )}
        <button
          type="button" className={`btn swing ${running || held ? "stop" : ""} ${choosing ? "long" : ""} ${held ? "held" : ""}`}
          disabled={!aiming && !running && !held} aria-disabled={held}
          onPointerDown={() => running && strokeTap()}
          onClick={(e) => (aiming ? startStroke() : e.detail === 0 && strokeTap())}
        >
          {t(locked ? "hud.locked" : phase === "line" ? "hud.lock" : phase === "power" || held ? "hud.hit" : "hud.swing")}
        </button>
      </div>
    </div>
  );
}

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
      <section className={`result ${strokes < par ? "orange" : strokes === par ? "cyan" : "grey"}`} aria-live="polite">
        <div className="result-side" aria-hidden="true">
          <strong>{strokes}</strong>
          <span>{formatToPar(strokes - par)}</span>
        </div>
        <div className="result-main">
          <h2>{t(`score.${key}`, { d: strokes - par })}</h2>
          <p className="result-line">{t("result.line", { strokes: count("strokes", strokes), par })}</p>
          <div className="result-progress">
            <Progress value={n} max={course.holes.length} text={t("home.progress", { n, total: course.holes.length })} />
            <span>{t("result.total", { total: formatToPar(toPar(round.scores, course.holes.map((h) => h.par))) })}</span>
          </div>
          <button type="button" className="btn wide" onClick={next}>
            {t(last ? "result.finish" : "result.next")}
          </button>
        </div>
      </section>
    </>
  );
}

/** The end of the round: the golfer on the left, numbers and the card on the right. */
function RoundResult({ onLeave }: { onLeave(): void }) {
  const { t, count } = useText();
  const course = useGame((s) => s.course)!;
  const round = useGame((s) => s.round)!;
  const newBest = useGame((s) => s.newBest);
  const restart = useGame((s) => s.restart);
  const total = round.scores.reduce((a, b) => a + b, 0);
  const over = round.scores.map((s, i) => s - course.holes[i].par);
  const tally = ([["eagle", (d) => d <= -2], ["birdie", (d) => d === -1], ["par", (d) => d === 0], ["over", (d) => d > 0]] as [("eagle" | "birdie" | "par" | "over"), (d: number) => boolean][])
    .map(([key, is]) => ({ key, n: over.filter(is).length }));
  return (
    <section className="round-result" aria-label={t("done.title")}>
      <Panel
        title={t("done.title")} sub={course.name} tone="orange"
        art={<Image src="/img/golfer-joy.webp" alt="" width={240} height={300} loading="eager" />}
        foot={
          <button type="button" onClick={onLeave}>
            <Icon name="home" />
            {t("done.home")}
          </button>
        }
      >
        <div className="round-top">
          <p className="big-score">
            <strong>{total}</strong>
            <span>{formatToPar(toPar(round.scores, course.holes.map((h) => h.par)))}</span>
            <small>{count("strokes", total).replace(/^\d+\s*/, "")}</small>
          </p>
          <ul className="tally">
            {tally.map(({ key, n }) => <li key={key}><b>{n}</b> {t(`tally.${key}`)}</li>)}
          </ul>
        </div>
        <p className={newBest ? "ribbon new" : "ribbon"}>
          <Icon name="trophy" size={26} />
          {newBest ? t("done.best") : t("done.previous", { n: loadBest()[course.id]?.strokes ?? total })}
        </p>
        <Scorecard holes={course.holes} scores={round.scores} brief />
        <button type="button" className="btn wide" onClick={restart}>
          <Icon name="again" stroke={3} />
          {t("done.again")}
        </button>
      </Panel>
    </section>
  );
}
