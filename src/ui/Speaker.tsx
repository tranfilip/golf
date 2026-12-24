"use client";

import { useEffect } from "react";
import { wake } from "@/game/mixer";
import { startMusic } from "@/game/music";
import { useSettings } from "@/lib/settings";

/** Whatever counts as a touch for one browser or another. */
const TOUCHES = ["pointerup", "touchend", "click", "keydown"] as const;

/** Switches the sound on with the first touch. It belongs to the frame around all pages, so the music never stops between them. */
export function Speaker() {
  useEffect(() => {
    useSettings.getState().init();
    const touch = () => {
      wake();
      startMusic();
    };
    for (const e of TOUCHES) window.addEventListener(e, touch, { capture: true, passive: true });
    return () => {
      for (const e of TOUCHES) window.removeEventListener(e, touch, { capture: true });
    };
  }, []);
  return null;
}
