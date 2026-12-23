"use client";

import { useEffect, useRef } from "react";
import { live, nowSeconds, powerNow, swayNow } from "@/game/live";
import { useGame } from "@/game/store";
import { POWER_LIGHT, POWER_MAX, ZONE, zoneOf, type Zone } from "@/game/stroke";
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

const percent = (x: number) => `${Math.round(x * 1000) / 10}%`;
/** Zones from the left to the right with their widths. */
const ZONES: { zone: Zone; width: string }[] = [
  { zone: "wildLeft", width: percent((1 - ZONE.wild) / 2) },
  { zone: "hook", width: percent((ZONE.wild - ZONE.fair) / 2) },
  { zone: "straight", width: percent(ZONE.fair) },
  { zone: "slice", width: percent((ZONE.wild - ZONE.fair) / 2) },
  { zone: "wildRight", width: percent((1 - ZONE.wild) / 2) },
];

/** First tap: how far the aiming line is from the chosen direction. The needle copies the line in the scene.
 *  Once it is stopped, the zone it hit stands out for a moment and says its name. */
export function SwayGauge() {
  const { t } = useText();
  const running = useGame((s) => s.phase === "line");
  const sway = useGame((s) => s.sway);
  const putt = useGame((s) => s.club === "putter");
  const needle = useRef<HTMLDivElement>(null);
  useNeedle(running, () => {
    if (needle.current) needle.current.style.left = `${50 - 50 * (running ? swayNow() : sway)}%`;
  });
  const hit = running ? null : zoneOf(sway);
  const names: Partial<Record<Zone, string>> = {
    wildLeft: t("hud.off"), wildRight: t("hud.off"),
    hook: t(putt ? "zone.left" : "hud.hook"), slice: t(putt ? "zone.right" : "hud.slice"),
  };
  return (
    <div className={hit ? "gauge sway stopped" : "gauge sway"} role="img" aria-label={hit ? t(zoneKey(hit, putt)) : t("hud.direction")}>
      <div className="gauge-track">
        {ZONES.map(({ zone, width }) => (
          <i key={zone} className={`${zone} ${zone === hit ? "hit" : ""}`} style={{ width }}>{names[zone]}</i>
        ))}
      </div>
      <div className="gauge-rail">
        <div className="gauge-needle" ref={needle} />
        {hit && <strong className={`gauge-tag ${hit}`} style={{ left: `${Math.min(86, Math.max(14, 50 - 50 * sway))}%` }}>{t(zoneKey(hit, putt))}</strong>}
      </div>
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
        <div className="gauge-mark" style={{ left: share(mark) }}><Icon name="flag" size={18} stroke={2.8} /></div>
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
  if (phase === "line") lockDirection(swayNow());
  else hit((reading.power = powerNow()));
}
