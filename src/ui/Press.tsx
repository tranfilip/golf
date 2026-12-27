"use client";

import { useEffect } from "react";

/** Shortest time a control stays pushed in, so that even a quick tap of a finger can be seen, in milliseconds. */
const HOLD = 130;
/** A finger that begins to scroll the list rests on a card for a moment first. Only then the card reacts. */
const SCROLL = 70;
const TARGETS = "button:not(.course-pick), a.btn, .course";
const SCROLLED = ".course, .course .btn, .club, .pill";

const idle = (el: HTMLElement) => (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true";

/** Pushes a control in and lets it come back by itself. For keys, which have no moment of release. */
export function push(el: HTMLElement | null): void {
  if (!el || idle(el)) return;
  el.dataset.pressed = "";
  setTimeout(() => delete el.dataset.pressed, HOLD);
}

let drop = () => {};
/** Lets go of whatever a finger has pushed in, because it is about to pull something instead. */
export const unpress = (): void => drop();

/**
 * Marks whatever is being pressed with `data-pressed`. Phones show `:active` late or not at all,
 * this way a finger, a mouse, a pen and a key get the same answer.
 */
export function Press() {
  useEffect(() => {
    let el: HTMLElement | null = null;
    let since = 0;
    let wait = 0;
    const show = () => {
      if (!el) return;
      wait = 0;
      since = performance.now();
      el.dataset.pressed = "";
    };
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || !(e.target instanceof Element)) return;
      cancel();
      el = e.target.closest<HTMLElement>(TARGETS);
      if (!el || idle(el)) return void (el = null);
      if (e.pointerType === "touch" && el.matches(SCROLLED)) wait = window.setTimeout(show, SCROLL);
      else show();
    };
    const up = () => {
      if (wait) {
        clearTimeout(wait);
        show();
      }
      const was = el;
      el = null;
      if (was) setTimeout(() => was !== el && delete was.dataset.pressed, Math.max(0, HOLD - (performance.now() - since)));
    };
    const cancel = () => {
      clearTimeout(wait);
      wait = 0;
      if (el) delete el.dataset.pressed;
      el = null;
    };
    drop = cancel;
    const key = (e: KeyboardEvent) => {
      if ((e.key !== "Enter" && e.key !== " ") || e.repeat || !(e.target instanceof Element)) return;
      const at = e.target.closest<HTMLElement>(TARGETS);
      if (e.key === "Enter" || at?.tagName === "BUTTON") push(at);
    };
    // The capture phase comes before the control itself, which may be gone after its own handler.
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", key, true);
    return () => {
      cancel();
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", key, true);
    };
  }, []);
  return null;
}
