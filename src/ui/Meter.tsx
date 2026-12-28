"use client";

import { memo, useLayoutEffect, useRef, type CSSProperties, type RefObject } from "react";
import { onFrame } from "@/game/frames";
import { live, nowSeconds } from "@/game/live";
import { sound } from "@/game/sound";
import { useGame, type Phase } from "@/game/store";
import { powerAt, swayAt, WIDE, zoneOf, type Zone } from "@/game/stroke";
import { POWER_LIGHT, POWER_MAX, WIDE_WIDTH } from "@/game/strokeconfig";
import { useText, type Key } from "@/i18n";
import { timed, watcher } from "@/lib/watcher";
import { Icon } from "./Icon";

/** Last stopped power, it stays visible while the ball is moving. */
export const reading = { power: 0 };

/**
 * The needle that runs on the screen: how many seconds after it has set off it was drawn the last time, null while none
 * runs, and at which moments of the page it was drawn before.
 */
export const needle = { seconds: null as number | null, drawn: [] as number[] };
/** So many of those moments are kept. */
const KEPT = 12;

/** One of the two bars: the phase in which its needle runs, where it is after so many seconds and where it stands otherwise. */
type Bar = { phase: Phase; at(seconds: number): number; rest(): number };
/** Something that follows the needle, and what it looks like with the needle at a place on a bar that is so many pixels wide. */
type Part = { el: HTMLElement; look(at: number, width: number): string };

/** The slide is as wide as the bar and carries the needle at its left end. */
const SLIDE = (at: number, width: number) => `translateX(${(at * width).toFixed(2)}px)`;
const FILL = (at: number) => `scaleX(${at.toFixed(4)})`;

/**
 * Runs the needle of a bar: with every turn of the display it is put where it belongs at the time of the picture, the same
 * time that the line in the scene goes by. All of that is done by the page itself. An animation that the browser runs on
 * its own would go on for a few more pictures after a tap, until the page has heard of it and can stop it, and then the
 * needle would have to jump back. This one stands still as soon as nobody moves it any more, and the place where the player
 * has seen it last is the one that counts, see `strokeTap`.
 */
function useNeedle(bar: Bar, slide: RefObject<HTMLElement | null>, fill?: RefObject<HTMLElement | null>): void {
  const running = useGame((s) => s.phase === bar.phase);
  /** How wide the bar is. Asked for once and told by the browser from then on: a page that is asked right after a tap has to be laid out at once. */
  const wide = useRef(NaN);
  // Before the first picture with the bar in it, so nobody sees the needle anywhere else.
  useLayoutEffect(() => {
    const parts: Part[] = [{ el: slide.current!, look: SLIDE }];
    if (fill) parts.push({ el: fill.current!, look: FILL });
    if (Number.isNaN(wide.current)) wide.current = slide.current!.getBoundingClientRect().width;
    const put = (at: number) => {
      for (const { el, look } of parts) el.style.transform = look(at, wide.current);
    };
    const draw = () => {
      // Asks the game itself: between a tap and the next render the needle has been stopped already.
      if (useGame.getState().phase !== bar.phase) return;
      needle.seconds = nowSeconds() - live.strokeStart;
      put(bar.at(needle.seconds));
      needle.drawn.push(performance.now());
      if (needle.drawn.length > KEPT) needle.drawn.shift();
    };
    let stop = () => {};
    if (running) {
      draw();
      stop = onFrame(draw);
    } else put(bar.rest());
    const watch = new ResizeObserver(([{ contentRect }]) => {
      if (Math.abs(contentRect.width - wide.current) < 0.01) return;
      wide.current = contentRect.width;
      put(running && needle.seconds !== null ? bar.at(needle.seconds) : bar.rest());
    });
    watch.observe(slide.current!);
    return () => {
      stop();
      watch.disconnect();
      if (running) needle.seconds = null;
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

/**
 * First tap: how far the aiming line is from the chosen direction. The needle copies the line in the scene.
 * Once it is stopped it stays there, the way back to the middle line is filled and the tag says how far it is.
 * The tag and the strokes behind it are there from the start and only wait to be seen, see `.off` in globals.css.
 */
export const SwayGauge = memo(function SwayGauge() {
  const { t } = useText();
  const locked = useGame((s) => s.phase === "locked");
  const sway = useGame((s) => s.sway);
  const putt = useGame((s) => s.club === "putter");
  const slide = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const said = useRef<HTMLDivElement>(null);
  const burst = useRef<HTMLDivElement>(null);
  useNeedle(SWAY, slide);
  const hit = zoneOf(sway);
  const at = placeOf(sway);
  const text = hit === "perfect" ? t("zone.perfect") : `${t(zoneKey(hit, putt))} ${t("percent", { n: offPercent(sway) })}`;
  // The tag jumps in as a whole together with the room around it, which always has the same size. So it has to be told where the middle of the tag is.
  useLayoutEffect(() => {
    const el = rail.current!;
    const tag = el.querySelector<HTMLElement>(".gauge-tag")!;
    const { offsetWidth, offsetHeight } = tag;
    const middle = `${(at * (el.clientWidth - offsetWidth) + offsetWidth / 2).toFixed(1)}px`;
    said.current!.style.transformOrigin = `${middle} calc(100% - ${offsetHeight / 2}px)`;
    burst.current!.style.left = middle;
  }, [at, text]);
  const wide = { width: percent(WIDE_WIDTH) };
  /** The word that the missing part has reached stands on red then. */
  const reached = (side: Zone) => (locked && hit === side ? "reached" : undefined);
  return (
    <div className="gauge sway" role="img" aria-label={locked ? text : t("hud.direction")}>
      <div className="gauge-track">
        <i className="wide left" style={wide} />
        <i className="wide right" style={wide} />
        <i className={locked && hit !== "perfect" ? `miss ${hit}` : "miss off"} style={{ left: percent(Math.min(at, 0.5)), width: percent(Math.abs(at - 0.5)) }} />
        {TICKS.map(({ n, left }) => <i key={n} className={Math.abs(n) === 1 ? "tick long" : "tick"} style={{ left }} />)}
        <b style={{ left: percent(WIDE_WIDTH / 2) }}>{t("hud.off")}</b>
        <b className={reached("wildLeft")} style={{ left: percent(placeOf(WIDE / 2)) }}>{t(putt ? "zone.left" : "hud.hook")}</b>
        <b className={reached("wildRight")} style={{ left: percent(placeOf(-WIDE / 2)) }}>{t(putt ? "zone.right" : "hud.slice")}</b>
        <b style={{ left: percent(1 - WIDE_WIDTH / 2) }}>{t("hud.off")}</b>
        <i className="middle" />
      </div>
      <div className="gauge-rail" ref={rail}>
        <div className="gauge-slide" ref={slide}><div className="gauge-needle" /></div>
        <div ref={burst} className={locked && hit === "perfect" ? "gauge-burst on" : "gauge-burst"}>
          {BURST.map((a) => <i key={a} style={{ "--turn": `${a}deg` } as CSSProperties} />)}
        </div>
        <div ref={said} className={locked ? `gauge-said on ${hit === "perfect" ? "great" : ""}` : "gauge-said off"}>
          <strong className={`gauge-tag ${hit}`} style={{ left: percent(at), "--at": percent(-at) } as CSSProperties}>{text}</strong>
        </div>
      </div>
    </div>
  );
});

/** Short flat strokes that fly out from behind the tag of a perfect shot, each in its own direction. */
const BURST = [-70, -42, -14, 14, 42, 70];

const share = (power: number) => `${(power / POWER_MAX) * 100}%`;

/** Second tap: power, with bands for an easy swing, the full one and an overswing. Where the last two meet is 100 %, the length shown next to the club. The only line is the hole. */
export const PowerGauge = memo(function PowerGauge() {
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
});

/** A tap in the very first moment is almost always the finger still leaving the button. */
const tooSoon = (seconds: number) => seconds < 0.12;

/** Length of the short buzz under the finger that has stopped a needle, in milliseconds. Phones that cannot do it stay still. */
const BUZZ = 15;

/** The player hears and feels that the needle stands. Whatever takes longer comes after this. */
function answer(): void {
  sound.tick();
  navigator.vibrate?.(BUZZ);
}

/**
 * The one tap that means "now": locks the direction first, then the power.
 * What counts is the place where the needle was drawn the last time, and from now on nobody moves it any more. So it stops
 * in the very picture that the player has tapped on, and it never stands anywhere else than on what has been recorded.
 * @param stamp the time of the event, only the hidden panel wants to know it
 */
export function strokeTap(stamp: number): void {
  const { phase, lockDirection, hit } = useGame.getState();
  if (phase !== "line" && phase !== "power") return;
  // Without a bar on the page there is still the line in the scene, which goes by the time of the picture.
  const seconds = needle.seconds ?? nowSeconds() - live.strokeStart;
  if (tooSoon(seconds)) return;
  if (watcher.tap) {
    const now = performance.now();
    const touched = stamp > 0 && stamp <= now ? stamp : now;
    watcher.tap({ at: now, late: now - touched, more: needle.drawn.filter((at) => at > touched).length });
  }
  timed("tap", () => {
    answer();
    if (phase === "line") lockDirection(swayAt(seconds, live.rhythm));
    else hit((reading.power = powerAt(seconds, live.rhythm)));
  });
}
