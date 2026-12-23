"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { clubById, isPutter, liePower, putterRange } from "@/game/clubs";
import { dist } from "@/game/geom";
import { live } from "@/game/live";
import { formatToPar, scoreKey, toPar } from "@/game/rules";
import { canSkip, useGame } from "@/game/store";
import { SURFACE_KEYS } from "@/game/surface";
import { useText, type Key } from "@/i18n";
import { useSettings } from "@/lib/settings";
import { loadBest } from "@/lib/storage";
import { hasWebGL } from "@/lib/webgl";
import { Icon } from "./Icon";
import { Meter, stopMeter } from "./Meter";
import { Scorecard } from "./Scorecard";
import { Credit, Settings } from "./Settings";
import { Sheet } from "./Sheet";

const GameCanvas = dynamic(() => import("@/scene/GameCanvas").then((m) => m.GameCanvas), { ssr: false });

if (process.env.NODE_ENV !== "production" && typeof window !== "undefined")
  Object.assign(window, { golfingers: { game: useGame, live } });

type Panel = "card" | "settings" | null;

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
  const [panel, setPanel] = useState<Panel>(null);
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
    <main className="play">
      <div className="canvas">
        <GameCanvas paused={panel !== null} />
      </div>
      <div className={curtain ? "curtain closed" : "curtain"} />
      <Touch />
      <Labels />
      {phase === "loading" ? <Loading /> : <Hud onPanel={setPanel} />}
      {phase === "holed" && <HoleResult />}
      {phase === "done" && <RoundResult onLeave={leave} />}
      {panel === "card" && course && round && (
        <Sheet title={t("card.title")} onClose={() => setPanel(null)}>
          <p className="sheet-sub">{course.name}</p>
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
      <h1>{text}</h1>
      <button type="button" className="btn" onClick={onAction}>{action}</button>
    </main>
  );
}

function Loading() {
  const { t } = useText();
  return (
    <div className="loading" role="status">
      <div className="loading-hole"><span /></div>
      <p>{t("loading")}</p>
    </div>
  );
}

/** Whole screen is the controller: drag to aim, tap to stop the meter or skip the fly-over. */
function Touch() {
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const down = (e: PointerEvent<HTMLDivElement>) => {
    const { phase, skip } = useGame.getState();
    if (phase === "power") return stopMeter();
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
      const fine = e.shiftKey ? 0.002 : 0.012;
      if (e.key === "ArrowLeft") g.turn(fine);
      else if (e.key === "ArrowRight") g.turn(-fine);
      else if (e.key === "ArrowUp") g.changeClub(-1);
      else if (e.key === "ArrowDown") g.changeClub(1);
      else if (e.key === "Escape") g.cancelMeter();
      else if (e.key === " ") {
        if (e.repeat) return;
        if (canSkip(g.phase)) g.skip();
        else if (g.phase === "holed") g.nextHole();
        else if (g.phase === "aim") g.startMeter();
        else stopMeter();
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
  const toPin = pin && (phase === "aim" || phase === "power") ? dist([live.ball.x, live.ball.y], pin) : 0;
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

function Hud({ onPanel }: { onPanel(p: Panel): void }) {
  const { t, count, distance } = useText();
  const phase = useGame((s) => s.phase);
  const course = useGame((s) => s.course);
  const world = useGame((s) => s.world);
  const round = useGame((s) => s.round);
  const outcome = useGame((s) => s.outcome);
  const overview = useGame((s) => s.overview);
  const toggle = useGame((s) => s.toggleOverview);
  if (!course || !world || !round) return null;
  const { hole } = world;
  const sunk = phase === "holed" || phase === "leave" || (phase === "pause" && outcome === "holed");
  const total = toPar(round.scores, course.holes.map((h) => h.par));
  const controls = phase === "aim" || phase === "power" || phase === "swing" || phase === "flight" || (phase === "pause" && outcome !== "holed");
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
        </nav>
      </div>
      {phase === "pause" && (outcome === "water" || outcome === "out") && (
        <div className="toast" role="status">
          <span className={outcome}><Icon name={outcome === "water" ? "drop" : "fence"} size={28} /></span>
          <div>
            <strong>{t(outcome === "water" ? "toast.water" : "toast.out")}</strong>
            <p>{t(outcome === "water" ? "toast.waterText" : "toast.outText")}</p>
          </div>
        </div>
      )}
      {canSkip(phase) && <p className="skip">{t("hud.skip")}</p>}
      {controls && <Controls />}
      <Credit className="on-map" />
    </div>
  );
}

function Controls() {
  const { t, distance } = useText();
  const phase = useGame((s) => s.phase);
  const club = useGame((s) => s.club);
  const lie = useGame((s) => s.lie);
  const world = useGame((s) => s.world)!;
  const round = useGame((s) => s.round)!;
  const { changeClub, startMeter, cancelMeter } = useGame.getState();
  const c = clubById(club);
  const share = liePower(c, lie);
  const reach = isPutter(c) ? putterRange(dist([live.ball.x, live.ball.y], world.hole.pin)) : c.carry * share;
  const fresh = round.scores.length === 0 && round.strokes < 2;
  const aiming = phase === "aim";
  const running = phase === "power";
  return (
    <div className={`controls ${aiming || running ? "" : "idle"}`}>
      {fresh && (aiming || running) && <p className="hint">{t(running ? "hud.hintStop" : "hud.hintAim")}</p>}
      <Meter />
      <div className="controls-row">
        {running ? (
          <button type="button" className="club-panel cancel" onClick={cancelMeter}>
            <Icon name="back" />
            {t("hud.cancel")}
          </button>
        ) : (
          <div className="club-panel">
            <button type="button" onClick={() => changeClub(-1)} disabled={!aiming} aria-label={t("hud.prevClub")}>
              <Icon name="back" />
            </button>
            <div className="club-name" aria-live="polite">
              <strong>{t(`club.${club}`)}</strong>
              <span>
                {t(`lie.${SURFACE_KEYS[lie]}` as Key)}, {t(isPutter(c) ? "hud.putt" : "hud.full", { d: distance(reach) })}
              </span>
            </div>
            <button type="button" onClick={() => changeClub(1)} disabled={!aiming} aria-label={t("hud.nextClub")}>
              <Icon name="next" />
            </button>
          </div>
        )}
        <button
          type="button" className={`btn swing ${running ? "stop" : ""}`} disabled={!aiming && !running}
          onPointerDown={() => running && stopMeter()} onClick={() => aiming && startMeter()}
        >
          {t(running ? "hud.stop" : "hud.swing")}
        </button>
      </div>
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
  return (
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
  );
}

function RoundResult({ onLeave }: { onLeave(): void }) {
  const { t } = useText();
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
            <p>{course.name}</p>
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
      </div>
    </section>
  );
}
