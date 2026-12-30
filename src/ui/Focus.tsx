"use client";

import { useEffect } from "react";

const ARROWS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
/** In a field the arrows only move within the text. */
const TEXT = "input:not([type=range]), textarea";

/**
 * Marks whatever has the focus without the keyboard with `data-quiet`, so that no outline runs around it.
 * `:focus-visible` alone is not enough: browsers show it in every field that has been tapped, and Safari also on what the page focuses by itself.
 */
export function Focus() {
  useEffect(() => {
    let keys = false;
    const mark = (el: Element | null) => {
      if (!(el instanceof HTMLElement || el instanceof SVGElement) || el === document.body) return;
      if (keys) delete el.dataset.quiet;
      else el.dataset.quiet = "";
    };
    const turn = (now: boolean) => {
      if (now === keys) return;
      keys = now;
      mark(document.activeElement);
    };
    const pointer = () => turn(false);
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) return;
      // With Alt, Tab goes through everything in Safari.
      if (e.key === "Tab" || (!e.altKey && ARROWS.includes(e.key) && !(e.target instanceof Element && e.target.matches(TEXT)))) turn(true);
    };
    const focus = (e: FocusEvent) => mark(e.target as Element | null);
    mark(document.activeElement);
    // The capture phase comes before the control itself, which may give the focus to something else.
    window.addEventListener("pointerdown", pointer, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("focusin", focus, true);
    return () => {
      window.removeEventListener("pointerdown", pointer, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("focusin", focus, true);
    };
  }, []);
  return null;
}
