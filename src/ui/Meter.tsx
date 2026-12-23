"use client";

import { useEffect, useRef } from "react";
import { live, nowSeconds, powerNow, swayNow } from "@/game/live";
import { useGame } from "@/game/store";
import { POWER_LIGHT, POWER_MAX } from "@/game/stroke";
import { useText } from "@/i18n";
import { Icon } from "./Icon";

/** Last stopped readings, they stay visible while the ball is moving. */
export const reading = { sway: 0, power: 0 };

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

/** First tap: how far the aiming line is from the chosen direction. The needle copies the line in the scene. */
export function SwayGauge() {
  const { t } = useText();
  const running = useGame((s) => s.phase === "line");
  const putt = useGame((s) => s.club === "putter");
  const needle = useRef<HTMLDivElement>(null);
  useNeedle(running, () => {
    if (needle.current) needle.current.style.left = `${50 - 50 * (running ? swayNow() : reading.sway)}%`;
  });
  return (
    <div className="gauge sway" role="img" aria-label={t("hud.direction")}>
      <div className="gauge-track">
        <i className="edge left" />
        <i className="fair" />
        <i className="edge right" />
        <b className="at-left">{t(putt ? "way.left" : "hud.hook")}</b>
        <b className="at-right">{t(putt ? "way.right" : "hud.slice")}</b>
      </div>
      <div className="gauge-rail"><div className="gauge-needle" ref={needle} /></div>
    </div>
  );
}

const share = (power: number) => `${(power / POWER_MAX) * 100}%`;

/** Second tap: power, with bands for an easy swing, the full one and an overswing. */
export function PowerGauge() {
  const { t } = useText();
  const running = useGame((s) => s.phase === "power");
  const mark = useGame((s) => s.mark);
  const needle = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  useNeedle(running, () => {
    const at = share(running ? powerNow() : reading.power);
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
        <b style={{ left: share((POWER_LIGHT + 1) / 2) }}>100 %</b>
        <b style={{ left: share((1 + POWER_MAX) / 2) }}>{t("hud.over")}</b>
      </div>
      <div className="gauge-rail">
        <div className="gauge-mark" style={{ left: share(mark) }}><Icon name="flag" size={16} /></div>
        <div className="gauge-needle" ref={needle} />
      </div>
    </div>
  );
}

/** A tap in the very first moment is almost always the finger still leaving the button. */
const tooSoon = () => nowSeconds() - live.strokeStart < 0.12;

/** The one tap that means "now": locks the direction first, then the power. */
export function strokeTap(): void {
  const { phase, lockDirection, hit } = useGame.getState();
  if ((phase !== "line" && phase !== "power") || tooSoon()) return;
  if (phase === "line") lockDirection((reading.sway = swayNow()));
  else hit((reading.power = powerNow()));
}
