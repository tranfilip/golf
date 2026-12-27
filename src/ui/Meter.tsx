"use client";

import { useLayoutEffect, useRef, type CSSProperties, type RefObject } from "react";
import { live, momentOf, nowSeconds, onHold, pageTime } from "@/game/live";
import { sound } from "@/game/sound";
import { useGame, type Phase } from "@/game/store";
import { powerAt, swayAt, WIDE, zoneOf, type Zone } from "@/game/stroke";
import { POWER_LIGHT, POWER_MAX, WIDE_WIDTH } from "@/game/strokeconfig";
import { useText, type Key } from "@/i18n";
import { watcher } from "@/lib/watcher";
import { Icon } from "./Icon";

/** Last stopped power, it stays visible while the ball is moving. */
export const reading = { power: 0 };

/** The needle on the screen. `move` stops it at a place on the bar, from 0 at the left end to 1 at the right one. It is null while there is no gauge. */
export const needle = { move: null as ((at: number) => void) | null };

/** One of the two bars: the phase in which its needle runs, where it is after so many seconds and where it stands otherwise. */
type Bar = { phase: Phase; at(seconds: number): number; rest(): number };
/** Something that follows the needle, and what it looks like with the needle at a place on a bar that is so many pixels wide. */
type Part = { el: HTMLElement; look(at: number, width: number): string };

/** The way there and back is cut into so many straight pieces. Between them the needle is never off by more than a tenth of a pixel. */
const PIECES = 128;

/** The slide is as wide as the bar and carries the needle at its left end. */
const SLIDE = (at: number, width: number) => `translateX(${(at * width).toFixed(2)}px)`;
const FILL = (at: number) => `scaleX(${at.toFixed(4)})`;

/**
 * Runs the needle of a bar. The browser is told its whole way at once and moves it on a layer of its own, with every turn of
 * the display: neither a picture of the scene that takes long nor anything else the page does can hold it up. Where it is
 * depends on nothing but the time, the same time that `strokeTap` goes by.
 */
function useNeedle(bar: Bar, slide: RefObject<HTMLElement | null>, fill?: RefObject<HTMLElement | null>): void {
  const running = useGame((s) => s.phase === bar.phase);
  // Before the first picture with the bar in it, so nobody sees the needle anywhere else.
  useLayoutEffect(() => {
    const parts: Part[] = [{ el: slide.current!, look: SLIDE }];
    if (fill) parts.push({ el: fill.current!, look: FILL });
    let { width } = slide.current!.getBoundingClientRect();
    let runs: Animation[] = [];
    const stop = (at: number) => {
      for (const { el, look } of parts) el.style.transform = look(at, width);
      for (const run of runs) run.cancel();
      runs = [];
    };
    const start = () => {
      // Asks the game itself: between a tap and the next render the needle has been stopped already.
      if (useGame.getState().phase !== bar.phase) return stop(bar.rest());
      stop(bar.at(0));
      const seconds = 2 * live.rhythm.cross;
      const begin = pageTime(live.strokeStart);
      runs = parts.map(({ el, look }) => {
        const way = Array.from({ length: PIECES + 1 }, (_, i) => ({ transform: look(bar.at((seconds * i) / PIECES), width) }));
        const run = el.animate(way, { duration: seconds * 1000, iterations: Infinity, fill: "backwards" });
        if (begin !== null) run.startTime = begin;
        else {
          run.pause();
          run.currentTime = (nowSeconds() - live.strokeStart) * 1000;
        }
        return run;
      });
    };
    start();
    needle.move = stop;
    const letGo = onHold(start);
    const watch = new ResizeObserver(([{ contentRect }]) => {
      if (Math.abs(contentRect.width - width) < 0.01) return;
      width = contentRect.width;
      start();
    });
    watch.observe(slide.current!);
    return () => {
      needle.move = null;
      watch.disconnect();
      letGo();
      for (const run of runs) run.cancel();
    };
  }, [running, bar, slide, fill]);
}

/** Name of a zone. A putt has no curve, so it only goes to one of the sides. */
export const zoneKey = (zone: Zone, putt: boolean): Key =>
  putt && zone === "hook" ? "zone.left" : putt && zone === "slice" ? "zone.right" : `zone.${zone}`;

/** Distance of a stopped needle from the middle line in percent, 100 is the end of the bar. */
export const offPercent = (sway: number) => Math.round(Math.abs(sway) * 100);

const percent = (x: number) => `${Math.round(x * 1000) / 10}%`;
/** Place on the direction bar, from 0 at the left end to 1 at the right one. */
const placeOf = (sway: number) => 0.5 - 0.5 * sway;
/** Small marks on both sides of the middle line, evenly spaced up to the red bands. The first two are longer. */
const TICKS = [1, 2, 3, 4, 5].flatMap((n) => [n, -n]).map((n) => ({ n, left: percent(placeOf((WIDE * n) / 6)) }));

const SWAY: Bar = { phase: "line", at: (seconds) => placeOf(swayAt(seconds, live.rhythm)), rest: () => placeOf(useGame.getState().sway) };
const POWER: Bar = { phase: "power", at: (seconds) => powerAt(seconds, live.rhythm) / POWER_MAX, rest: () => reading.power / POWER_MAX };

/** First tap: how far the aiming line is from the chosen direction. The needle copies the line in the scene.
 *  Once it is stopped it stays there, the way back to the middle line is filled and the tag says how far it is. */
export function SwayGauge() {
  const { t } = useText();
  const running = useGame((s) => s.phase === "line");
  const sway = useGame((s) => s.sway);
  const putt = useGame((s) => s.club === "putter");
  const slide = useRef<HTMLDivElement>(null);
  useNeedle(SWAY, slide);
  const hit = running ? null : zoneOf(sway);
  const at = placeOf(sway);
  const text = hit && (hit === "perfect" ? t("zone.perfect") : `${t(zoneKey(hit, putt))} ${t("percent", { n: offPercent(sway) })}`);
  const wide = { width: percent(WIDE_WIDTH) };
  return (
    <div className="gauge sway" role="img" aria-label={text ?? t("hud.direction")}>
      <div className="gauge-track">
        <i className="wide left" style={wide} />
        <i className="wide right" style={wide} />
        {hit && hit !== "perfect" && <i className={`miss ${hit}`} style={{ left: percent(Math.min(at, 0.5)), width: percent(Math.abs(at - 0.5)) }} />}
        {TICKS.map(({ n, left }) => <i key={n} className={Math.abs(n) === 1 ? "tick long" : "tick"} style={{ left }} />)}
        <b style={{ left: percent(WIDE_WIDTH / 2) }}>{t("hud.off")}</b>
        <b style={{ left: percent(placeOf(WIDE / 2)) }}>{t(putt ? "zone.left" : "hud.hook")}</b>
        <b style={{ left: percent(placeOf(-WIDE / 2)) }}>{t(putt ? "zone.right" : "hud.slice")}</b>
        <b style={{ left: percent(1 - WIDE_WIDTH / 2) }}>{t("hud.off")}</b>
        <i className="middle" />
      </div>
      <div className="gauge-rail">
        <div className="gauge-slide" ref={slide}><div className="gauge-needle" /></div>
        {hit && (
          <strong className={`gauge-tag ${hit}`} style={{ left: percent(at), "--at": percent(-at) } as CSSProperties}>
            {hit === "perfect" && <Burst />}
            <span>{text}</span>
          </strong>
        )}
      </div>
    </div>
  );
}

/** Short flat strokes that fly out from behind the tag of a perfect shot. */
const Burst = () => <>{[-70, -42, -14, 14, 42, 70].map((a) => <i key={a} style={{ "--turn": `${a}deg` } as CSSProperties} />)}</>;

const share = (power: number) => `${(power / POWER_MAX) * 100}%`;

/** Second tap: power, with bands for an easy swing, the full one and an overswing. Where the last two meet is 100 %, the length shown next to the club. The only line is the hole. */
export function PowerGauge() {
  const { t } = useText();
  const mark = useGame((s) => s.mark);
  // Where no power on the gauge gets to the hole, the line stands at the longest shot without an overswing.
  const far = mark > POWER_MAX;
  const line = far ? 1 : mark;
  const slide = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  useNeedle(POWER, slide, fill);
  return (
    <div className="gauge power" role="img" aria-label={t("hud.power")}>
      <div className="gauge-track">
        <i className="light" style={{ width: share(POWER_LIGHT) }} />
        <i className="full" style={{ left: share(POWER_LIGHT), width: share(1 - POWER_LIGHT) }} />
        <i className="over" style={{ left: share(1), right: 0 }} />
        <div className="gauge-fill" ref={fill} />
        <b style={{ left: share(POWER_LIGHT / 2) }}>{t("hud.light")}</b>
        <b style={{ left: share((POWER_LIGHT + 1) / 2) }}>{t("percent", { n: 100 })}</b>
        <b style={{ left: share((1 + POWER_MAX) / 2) }}>{t("hud.over")}</b>
      </div>
      <div className="gauge-rail">
        <div className={far ? "gauge-mark far" : "gauge-mark"} style={{ left: share(line), "--at": line / POWER_MAX } as CSSProperties}>
          <span><Icon name="flag" size={16} />{t(far ? "hud.cupFar" : "hud.cup")}</span>
        </div>
        <div className="gauge-slide" ref={slide}><div className="gauge-needle" /></div>
      </div>
    </div>
  );
}

/** A tap in the very first moment is almost always the finger still leaving the button. */
const tooSoon = (seconds: number) => seconds < 0.12;

/** Length of the short buzz under the finger that has stopped a needle, in milliseconds. Phones that cannot do it stay still. */
const BUZZ = 15;

/** The needle stands on the recorded value at once and the player hears and feels it. Whatever takes longer comes after this. */
function freeze(at: number): void {
  needle.move?.(at);
  sound.tick();
  navigator.vibrate?.(BUZZ);
}

/**
 * The one tap that means "now": locks the direction first, then the power.
 * `stamp` is the time of the event. What counts is where the needle was at that very moment, not in the last picture or in
 * the one that comes next.
 */
export function strokeTap(stamp: number): void {
  const { phase, lockDirection, hit } = useGame.getState();
  if (phase !== "line" && phase !== "power") return;
  const seconds = momentOf(stamp) - live.strokeStart;
  if (tooSoon(seconds)) return;
  if (phase === "line") {
    const sway = swayAt(seconds, live.rhythm);
    freeze(placeOf(sway));
    lockDirection(sway);
  } else {
    reading.power = powerAt(seconds, live.rhythm);
    freeze(reading.power / POWER_MAX);
    hit(reading.power);
  }
  watcher.tap?.();
}
