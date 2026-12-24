import type { ReactNode } from "react";
import type { Daytime } from "@/game/daylight";
import type { WeatherKind } from "@/game/weather";

const RAYS = [0, 45, 90, 135, 180, 225, 270, 315];
/** Sun low above the horizon. The arrow tells whether it comes or goes. */
const low = (arrow: string) => (
  <>
    <path className="line sun" d={`M3 19.5h18M4.2 9.2l1.3 1.3M19.8 9.2l-1.3 1.3${arrow}`} />
    <path className="sun" d="M5.8 16.7a6.2 6.2 0 0 1 12.4 0z" />
  </>
);
const TIMES: Record<Daytime, ReactNode> = {
  sunrise: low("M12 7.3V2.5M9.7 4.6L12 2.3l2.3 2.3"),
  day: (
    <>
      <circle className="sun" cx="12" cy="12" r="4.6" />
      {RAYS.map((a) => <path key={a} className="line sun" d="M12 4.7V2.6" transform={`rotate(${a} 12 12)`} />)}
    </>
  ),
  sunset: low("M12 2.3v4.8M9.7 5L12 7.3 14.3 5"),
  night: <path className="sun" d="M20.5 14.8A9 9 0 1 1 10.3 3.2a7.2 7.2 0 0 0 10.2 11.6z" />,
};

/** Cloud with its foot at y = 0. */
const cloud = (x: number, y: number, s = 1) => (
  <path className="cloud" transform={`translate(${x} ${y}) scale(${s})`} d="M4.3 0a4.1 4.1 0 0 1-.4-8.2 5.7 5.7 0 0 1 10.9-1.3A4.8 4.8 0 0 1 15.2 0z" />
);
const flake = (x: number, y: number) => <circle key={x} className="flake" cx={x} cy={y} r="1.5" />;
const WEATHERS: Record<WeatherKind, ReactNode> = {
  clear: null,
  partly: cloud(0.5, 21.5, 0.78),
  cloudy: cloud(0.5, 21.5, 1.06),
  rain: <>{cloud(1, 16.8, 0.94)}<path className="line drop" d="M6.2 19.5l-1 2.7M11.2 19.5l-1 2.7M16.2 19.5l-1 2.7" /></>,
  fog: <>{cloud(1, 15.2, 0.94)}<path className="line mist" d="M3 18.3h15M6 22h15" /></>,
  snow: <>{cloud(1, 16.8, 0.94)}{[5.2, 10.5, 15.8].map((x, i) => flake(x, i === 1 ? 22 : 20.3))}</>,
};

/** The sky at a glance: sun or moon, and what is in front of it. The crescent turns its full side away from the cloud. */
export function SkyIcon({ time, kind, size = 30 }: { time: Daytime; kind: WeatherKind; size?: number }) {
  return (
    <svg className="sky-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <g transform={kind === "clear" ? undefined : `translate(9.4 -0.8) scale(0.62) rotate(${time === "night" ? 180 : 0} 12 12)`}>{TIMES[time]}</g>
      {WEATHERS[kind]}
    </svg>
  );
}
