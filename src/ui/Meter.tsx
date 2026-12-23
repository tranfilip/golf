"use client";

import { useEffect, useRef } from "react";
import { live, meterAt, nowSeconds } from "@/game/live";
import { useGame } from "@/game/store";
import { useText } from "@/i18n";
import { Icon } from "./Icon";

/** Last stopped reading, stays visible while the ball is moving. */
export const reading = { value: 0 };

/** Power gauge. The fill is moved directly, React only renders the frame around it. */
export function Meter() {
  const { t } = useText();
  const phase = useGame((s) => s.phase);
  const mark = useGame((s) => s.mark);
  const putter = useGame((s) => s.club === "putter");
  const fill = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const paint = (v: number) => {
      if (fill.current) fill.current.style.transform = `translateX(${(v - 1) * 100}%)`;
    };
    if (phase === "aim" || phase === "intro" || phase === "travel" || phase === "leave") return paint(0);
    if (phase !== "power") return paint(reading.value);
    let raf = 0;
    const loop = () => {
      paint(meterAt(nowSeconds(), putter));
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [phase, putter]);

  return (
    <div className={`meter ${phase === "power" ? "running" : ""}`} role="img" aria-label={t("hud.power")}>
      <div className="meter-track">
        <div className="meter-fill" ref={fill} />
        <i style={{ left: "25%" }} />
        <i style={{ left: "50%" }} />
        <i style={{ left: "75%" }} />
      </div>
      <div className="meter-mark" style={{ left: `calc(5px + (100% - 10px) * ${mark})` }}>
        <Icon name="flag" size={16} />
      </div>
    </div>
  );
}

export function stopMeter(): void {
  const { phase, club, hit } = useGame.getState();
  if (phase !== "power") return;
  // A tap in the very first moment is almost always the finger still leaving the button.
  if (nowSeconds() - live.meterStart < 0.12) return;
  reading.value = meterAt(nowSeconds(), club === "putter");
  hit(reading.value);
}
