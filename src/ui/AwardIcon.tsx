import { memo, type ReactNode } from "react";
import type { AwardId, Tier } from "@/lib/awards";

/** One outline icon for every achievement, drawn on the same 24 px grid as those in Icon.tsx. */
const PATHS: Record<AwardId, ReactNode> = {
  par: <path d="M8 19V4l9 3.8L8 11.5M3 20c5-1.8 13-1.8 18 0" />,
  birdie: <path d="M3 11.5l3.5-1.2A4.3 4.3 0 0 1 14.5 9L21 6.5c-.3 6.5-3.7 10-9 10-3.5 0-5.7-2.2-5.5-5.5M10.5 16.5V20M13.5 16.3V20M10 9.2v.1" />,
  round: <path d="M5 3.5h14v17H5zM5 8h14M8.5 14l2.5 2.5 4.5-5" />,
  "drive-220": (
    <>
      <circle cx="12" cy="7.5" r="4.5" />
      <path d="M8.5 14.5h7M12 14.5V21M5 21h14" />
    </>
  ),
  "putt-5": (
    <>
      <path d="M15 3L9.5 16.5M4 16.5h6.5V20H6.5A2.5 2.5 0 0 1 4 17.5z" />
      <circle cx="17.5" cy="18" r="2" />
    </>
  ),
  "pars-3": <path d="M4 7l2 2 3.5-4M4 13l2 2 3.5-4M4 19l2 2 3.5-4M13.5 7H20M13.5 13H20M13.5 19H20" />,
  dry: <path d="M8 8.7C6.8 10.6 6 12.4 6 14a6 6 0 0 0 10.5 4M9.8 6.2C10.5 5.3 11.2 4.4 12 3.5c3.5 4.2 6 7.3 6 10.3M4 4l16 16" />,
  rain: <path d="M7 14a4 4 0 0 1-.3-8A5.5 5.5 0 0 1 17 6.5a3.8 3.8 0 0 1 .2 7.5zM8 17.5l-1 3M12.5 17.5l-1 3M17 17.5l-1 3" />,
  night: <path d="M19.5 14.5A8.3 8.3 0 1 1 10.5 3.5a6.8 6.8 0 0 0 9 11zM17.5 4v4M15.5 6h4" />,
  wind: <path d="M3 9h11a2.8 2.8 0 1 0-2.7-3.5M3 13h15.5a2.6 2.6 0 1 1-2.5 3.3M3 17h7.5a2.2 2.2 0 1 1-2.1 2.8" />,
  eagle: <path d="M12 9.5C10.5 6.5 7 5 2.5 5.5c0 5 3 8.5 7.5 9L8.5 19l3.5-1.5 3.5 1.5-1.5-4.5c4.5-.5 7.5-4 7.5-9-4.5-.5-8 1-9.5 4zM12 9.5V6" />,
  "under-par": <path d="M3.5 6h17M12 10v10M7.5 15.5L12 20l4.5-4.5" />,
  "rounds-10": <path d="M8 3.5h12v13H8zM8 7.5h12M4 7.5v13h12M11.5 12h5" />,
  "birdies-2": <path d="M2.5 9C5 5.5 8 6 9 9.5 10 6 13 5.5 15.5 9M8.5 17c2.5-3.5 5.5-3 6.5.5 1-3.5 4-4 6.5-.5" />,
  "chip-in": (
    <>
      <path d="M3.5 15C6 5 14 4.5 17.5 14M13.5 11.5l4 3 2-4.5" />
      <ellipse cx="17" cy="19" rx="4.5" ry="1.8" />
    </>
  ),
  sand: <path d="M12 3v11M5.5 14h13M5.5 14v3.5M9.8 14v3.5M14.2 14v3.5M18.5 14v3.5M3 21c3-1 5 .5 9-.2 3.5-.6 6-.6 9 .2" />,
  "drive-250": (
    <>
      <path d="M17.5 3L11 15.5M11 15.5c-3.5-1.5-7 .5-7 3.5h8.5c.8-1.2.3-2.8-1.5-3.5z" />
      <circle cx="18.5" cy="17.5" r="2" />
    </>
  ),
  "putt-10": (
    <>
      <circle cx="5.5" cy="17" r="2.5" />
      <path d="M10.5 16.5h.1M14 15.5h.1M17 18.5V4l-6 2.5 6 2.5" />
      <path d="M13.5 19.5c2-1 5-1 7 0" />
    </>
  ),
  "greens-10": (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <path d="M12 12v.1" />
    </>
  ),
  weathers: (
    <>
      <path d="M7 11.5a4 4 0 1 1 6.5-4.3M9.5 1.8v.7M4 4.2l.6.6M2 9.7h.7M15 4.2l-.6.6" />
      <path d="M9 20.5a3.7 3.7 0 0 1-.2-7.3A5 5 0 0 1 18 14a3.3 3.3 0 0 1 0 6.5z" />
    </>
  ),
  originals: <path d="M5 21V8h3v2.5h2.5V8h3v2.5H16V8h3v13zM10 21v-4a2 2 0 0 1 4 0v4M12 8V3l4 1.3-4 1.4" />,
  country: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18" />
    </>
  ),
  ace: (
    <>
      <path d="M9 5.5L12.5 3v11M9.5 14h6" />
      <ellipse cx="12" cy="18.5" rx="8" ry="2.8" />
    </>
  ),
  albatross: <path d="M1.8 7.5C6 5.5 9.5 7 12 10.5c2.5-3.5 6-5 10.2-3M12 10.5v3.3M3 17.5c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0M6 21c2-1.3 4-1.3 6 0s4 1.3 6 0" />,
  "no-bogey": <path d="M12 2.8l8 2.7v6c0 4.8-3 8-8 9.8-5-1.8-8-5-8-9.8v-6zM8.3 11.8l2.7 2.7 4.8-5.3" />,
  "pars-9": (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 6.5V12l3.8 2.5" />
    </>
  ),
  "birdies-3": <path d="M7 6.5c2-2.8 4.3-2.4 5 .5.7-2.9 3-3.3 5-.5M2 13c2-2.8 4.3-2.4 5 .5.7-2.9 3-3.3 5-.5M12 19c2-2.8 4.3-2.4 5 .5.7-2.9 3-3.3 5-.5" />,
  "birdies-100": <path d="M3 13.5h18c-.5 4.5-4 7-9 7s-8.5-2.5-9-7zM5.5 13.5c0-3 1-5 2.7-5s2.7 2 2.7 5M13 13.5c0-3 1-5 2.7-5s2.8 2 2.8 5M9 10.5c.3-3.5 1.3-6 3-6s2.7 2.5 3 5" />,
  "drive-280": (
    <>
      <path d="M2.5 20.5C4 10 9 5 15.5 6.2M2.5 14c.7-2.5 1.7-4.5 3-6M8 20.5c.5-4 2-7 4.5-8.7" />
      <circle cx="18.8" cy="7.5" r="2.9" />
    </>
  ),
  "putt-20": (
    <>
      <circle cx="5" cy="19" r="2" />
      <path d="M8 18.5c6 0 9-1.5 9-4s-9-2-9-5S11.5 6 14 6" />
      <ellipse cx="18.5" cy="6" rx="2.8" ry="1.7" />
    </>
  ),
  "shot-100": (
    <>
      <circle cx="12" cy="12" r="7" />
      <path d="M12 2v5M12 17v5M2 12h5M17 12h5" />
    </>
  ),
  "rounds-100": <path d="M9 21.5C5 20 3 17 3 13c0-3.5 1.5-6.5 4.5-9M15 21.5c4-1.5 6-4.5 6-8.5 0-3.5-1.5-6.5-4.5-9M3.3 11.5c2 0 3 .8 3.2 2.5M5 16.5c1.8-.5 3 0 3.7 1.5M20.7 11.5c-2 0-3 .8-3.2 2.5M19 16.5c-1.8-.5-3 0-3.7 1.5M12 9v5" />,
  czech: <path d="M3 5h18v14H3zM3 5l8.5 7L3 19M11.5 12H21" />,
};

/** A flat plate like a button, in the colour of its tier. Grey as long as it has not been reached. */
export const AwardIcon = memo(function AwardIcon({ id, tier, won = true, size = 52 }: { id: AwardId; tier: Tier; won?: boolean; size?: number }) {
  return (
    <span className={`badge ${won ? tier : "locked"}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg className="icon" width={size * 0.6} height={size * 0.6} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        {PATHS[id]}
      </svg>
    </span>
  );
});
