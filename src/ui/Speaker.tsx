"use client";

import { useEffect } from "react";
import { setUp, wake } from "@/game/mixer";
import { startMusic } from "@/game/music";
import { WEBKIT } from "@/lib/engine";
import { useSettings } from "@/lib/settings";

/** Whatever counts as a touch for one browser or another. */
const TOUCHES = ["pointerup", "touchend", "click", "keydown"] as const;

/** Milliseconds after the page has come up, when the browser has less to do. */
const EARLY = 1200;

/** Switches the sound on with the first touch. It belongs to the frame around all pages, so the music never stops between them. */
export function Speaker() {
  useEffect(() => {
    useSettings.getState().init();
    const touch = () => {
      wake();
      startMusic();
    };
    for (const e of TOUCHES) window.addEventListener(e, touch, { capture: true, passive: true });
    // Safari lets a page get ready for that on its own. Other browsers would complain, and they are quick enough anyway.
    const early = setTimeout(() => WEBKIT && window.AudioContext && setUp(), EARLY);
    return () => {
      clearTimeout(early);
      for (const e of TOUCHES) window.removeEventListener(e, touch, { capture: true });
    };
  }, []);
  return null;
}
