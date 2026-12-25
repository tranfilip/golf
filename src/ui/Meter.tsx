"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { live, momentOf, powerNow, swayNow } from "@/game/live";
import { sound } from "@/game/sound";
import { useGame } from "@/game/store";
import { powerAt, swayAt, WIDE, zoneOf, type Zone } from "@/game/stroke";
import { POWER_LIGHT, POWER_MAX, WIDE_WIDTH } from "@/game/strokeconfig";
import { useText, type Key } from "@/i18n";
import { Icon } from "./Icon";

/** Last stopped power, it stays visible while the ball is moving. */
export const reading = { power: 0 };

/** The needle on the screen. `move` takes it to a place on the bar, from 0 at the left end to 1 at the right one. It is null while there is no gauge. */
export const needle = { move: null as ((at: number) => void) | null };

/** Puts the needle where `place` says, in every frame while `running`, otherwise once. */
function useNeedle(running: boolean, place: () => number, move: (at: number) => void): void {
  useEffect(() => {
    needle.move = move;
    move(place());
    let raf = 0;
    const loop = () => {
      move(place());
      raf = requestAnimationFrame(loop);
    };
    if (running) raf = requestAnimationFrame(loop);
    return () => {
      needle.move = null;
      cancelAnimationFrame(raf);
    };
  });
}

/** The slide is as wide as the bar, so its own width is the way of the needle. Nothing has to be laid out again when it moves. */
const slideTo = (slide: HTMLElement | null, at: number) => slide && (slide.style.transform = `translateX(${100 * at}%)`);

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

/** First tap: how far the aiming line is from the chosen direction. The needle copies the line in the scene.
 *  Once it is stopped it stays there, the way back to the middle line is filled and the tag says how far it is. */
export function SwayGauge() {
  const { t } = useText();
  const running = useGame((s) => s.phase === "line");
  const sway = useGame((s) => s.sway);
  const putt = useGame((s) => s.club === "putter");
  const slide = useRef<HTMLDivElement>(null);
  useNeedle(running, () => {
    // Asks the game itself: a picture between the tap and the next render must already show where the needle was stopped.
    const now = useGame.getState();
    return placeOf(now.phase === "line" ? swayNow() : now.sway);
  }, (at) => slideTo(slide.current, at));
  const hit = running ? null : zoneOf(sway);
  const at = placeOf(sway);
  const text = hit && (hit === "perfect" ? t("zone.perfect") : `${t(zoneKey(hit, putt))} ${t("hud.offBy", { n: offPercent(sway) })}`);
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

/** Second tap: power, with bands for an easy swing, the full one and an overswing. The line between the last two is 100 %, the length shown next to the club. */
export function PowerGauge() {
  const { t } = useText();
  const running = useGame((s) => s.phase === "power");
  const mark = useGame((s) => s.mark);
  const slide = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  useNeedle(running, () => (useGame.getState().phase === "power" ? powerNow() : reading.power) / POWER_MAX, (at) => {
    slideTo(slide.current, at);
    if (fill.current) fill.current.style.transform = `scaleX(${at})`;
  });
  return (
    <div className="gauge power" role="img" aria-label={t("hud.power")}>
      <div className="gauge-track">
        <i className="light" style={{ width: share(POWER_LIGHT) }} />
        <i className="full" style={{ left: share(POWER_LIGHT), width: share(1 - POWER_LIGHT) }} />
        <i className="over" style={{ left: share(1), right: 0 }} />
        <div className="gauge-fill" ref={fill} />
        <b style={{ left: share(POWER_LIGHT / 2) }}>{t("hud.light")}</b>
        <i className="line" style={{ left: share(1) }} />
        <b className="hundred" style={{ left: share(1) }}>100 %</b>
        <b style={{ left: share((1 + POWER_MAX) / 2) }}>{t("hud.over")}</b>
      </div>
      <div className="gauge-rail">
        {mark <= POWER_MAX
          ? <div className="gauge-mark" style={{ left: share(mark), "--at": `${(-mark / POWER_MAX) * 100}%` } as CSSProperties}><span><Icon name="flag" size={16} />{t("hud.cup")}</span></div>
          // No power on the gauge gets to the hole. The end of the bar only says so, there is no mark to stop at.
          : <div className="gauge-mark far"><span><Icon name="flag" size={16} />{t("hud.cupFar")}</span></div>}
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
}
