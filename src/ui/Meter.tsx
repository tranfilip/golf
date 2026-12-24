"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { live, momentOf, nowSeconds, powerNow, swayNow } from "@/game/live";
import { useGame } from "@/game/store";
import { powerAt, WIDE, zoneOf, type Zone } from "@/game/stroke";
import { POWER_LIGHT, POWER_MAX, WIDE_WIDTH } from "@/game/strokeconfig";
import { useText, type Key } from "@/i18n";
import { Icon } from "./Icon";

/** Last stopped power, it stays visible while the ball is moving. */
export const reading = { power: 0 };

/** Calls `paint` in every frame while `running`, otherwise once. */
function useNeedle(running: boolean, paint: () => void): void {
  useEffect(() => {
    paint();
    if (!running) return;
    let raf = requestAnimationFrame(function loop() {
      paint();
      raf = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(raf);
  });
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

/** First tap: how far the aiming line is from the chosen direction. The needle copies the line in the scene.
 *  Once it is stopped it stays there, the way back to the middle line is filled and the tag says how far it is. */
export function SwayGauge() {
  const { t } = useText();
  const running = useGame((s) => s.phase === "line");
  const sway = useGame((s) => s.sway);
  const putt = useGame((s) => s.club === "putter");
  const needle = useRef<HTMLDivElement>(null);
  useNeedle(running, () => {
    if (needle.current) needle.current.style.left = `${100 * placeOf(running ? swayNow() : sway)}%`;
  });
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
        <div className="gauge-needle" ref={needle} />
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
  const needle = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  useNeedle(running, () => {
    // Asks the game itself: a picture between the tap and the next render must already show the power that was stopped.
    const at = share(useGame.getState().phase === "power" ? powerNow() : reading.power);
    if (needle.current) needle.current.style.left = at;
    if (fill.current) fill.current.style.width = at;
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
        <div className="gauge-needle" ref={needle} />
      </div>
    </div>
  );
}

/** A tap in the very first moment is almost always the finger still leaving the button. */
const tooSoon = (seconds: number) => seconds < 0.12;

/**
 * The one tap that means "now": locks the direction first, then the power.
 * `stamp` is the time of the event. The power is the one at that very moment, not the one of the picture that comes next.
 */
export function strokeTap(stamp: number): void {
  const { phase, lockDirection, hit } = useGame.getState();
  if (phase === "line" && !tooSoon(nowSeconds() - live.strokeStart)) lockDirection(swayNow());
  if (phase !== "power") return;
  const seconds = momentOf(stamp) - live.strokeStart;
  if (!tooSoon(seconds)) hit((reading.power = powerAt(seconds, live.rhythm)));
}
