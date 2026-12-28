import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { nextFrame, type Frame } from "@/game/frames";
import { WEBKIT } from "@/lib/engine";
import { hush } from "@/lib/hush";
import { Glide, Hand, PULL, pulled, stopFor, Swipe } from "./glide";
import { unpress } from "./Press";

/** Pixels that a finger moves before it pulls the strip. */
const SLOP = 6;
/** A finger that starts this close to the side of an iPhone turns the page to the one before, unless its very first touch is taken. */
const EDGE = 32;
/** Share of its place that a card takes when it is not the picked one, see --size in globals.css. */
const SHRUNK = 0.9;
/** When the touchpad has been quiet for so many milliseconds and pictures, the fingers have left. */
const LIFTED = { time: 90, pictures: 3 };

export type Strip = {
  /** Brings a card to the left edge, or as far as the strip goes. */
  show(n: number, smooth: boolean): void;
  /** Card it is running to by itself, those it passes on the way do not count. */
  readonly goal: number | null;
  /** Two fingers on a touchpad have moved to the side. */
  swipe(by: number, at: number): void;
};

/**
 * Moves the strip of cards. It is not scrolled but shifted as one picture: the page has nothing to lay out anew on the way, and
 * the browser cannot take the swipe for one between pages, as Safari does.
 * @param cards  the list, the box around it is what fingers touch
 * @param near   called with the card that is closest to the left edge whenever a hand or its swing has moved the strip. Gets all stops, the last cards share the end of the strip.
 */
export function useStrip(cards: RefObject<HTMLUListElement | null>, near: (place: number, stops: number[]) => void): RefObject<Strip> {
  const tell = useRef(near);
  useLayoutEffect(() => {
    tell.current = near;
  });
  const strip = useRef<Strip>({ show() {}, goal: null, swipe() {} });
  useLayoutEffect(() => {
    const list = cards.current!;
    const box = list.parentElement!;
    const glide = new Glide();
    const pad = new Swipe();
    let stops: number[] = [];
    let end = 0;
    let goal: number | null = null;
    /** Calls off the next picture, null while none has been asked for. */
    let next: (() => void) | null = null;
    /** Fingers on the touchpad: when they have moved last, and the pictures since then. */
    let pads: { at: number; pictures: number } | null = null;
    /** Finger on the strip: where it came down, where the strip was then, and whether it pulls already. */
    let hand: { id: number; x: number; y: number; from: number; pulls: boolean; moving: boolean; edge: boolean; pace: Hand } | null = null;
    /** Where the strip was when the fingers came to the touchpad. */
    let taken = 0;
    let dots = 1;
    /** Where the first card begins, and the width of a card and of the box. */
    let [edge, width, wide] = [0, 0, 0];
    /** First and last card on the screen when the strip has come to rest. */
    let [first, last] = [-1, -1];
    /** Whoever has pulled the strip has not meant to press the card under the finger. */
    let swallow = false;

    /** Only here the page is asked for its measures. */
    const measure = () => {
      const { paddingLeft, paddingRight } = getComputedStyle(list);
      const count = list.children.length;
      width = count ? parseFloat(getComputedStyle(list.children[0]).width) || 0 : 0;
      wide = box.clientWidth;
      edge = parseFloat(paddingLeft);
      dots = window.devicePixelRatio || 1;
      // On a whole pixel, like the end of anything that is scrolled.
      end = Math.max(0, Math.round(edge + count * width + parseFloat(paddingRight) - wide));
      first = last = -1;
      stops = Array.from({ length: count }, (_, n) => Math.min(end, n * width));
    };
    const place = () => void (list.style.transform = `translate3d(${-Math.round(glide.at * dots) / dots}px, 0, 0)`);
    /** Only when it stands still. On the way all that counts is where the strip is, and a finger that stops it means none of the cards. */
    const rest = () => {
      if (!width) return;
      // Chrome gives a finger that comes down between two cards to the closer one. When that is off the screen, the touch would be lost.
      const gap = ((1 - SHRUNK) / 2) * width;
      const [from, to] = [Math.floor((glide.at - edge + gap + 1) / width), Math.ceil((glide.at + wide - edge - gap - 1) / width) - 1];
      if (first === from && last === to) return;
      [first, last] = [from, to];
      [...list.children].forEach((card, n) => {
        const { style } = card as HTMLElement;
        const events = n < first || n > last ? "none" : "";
        if (style.pointerEvents !== events) style.pointerEvents = events;
      });
    };
    const frame = ({ time }: Frame) => {
      next = null;
      const moves = glide.step(time);
      place();
      if (goal === null) tell.current(glide.at, stops);
      if (pads && ++pads.pictures > LIFTED.pictures && performance.now() - pads.at > LIFTED.time) {
        pads = null;
        pad.release(performance.now());
        return letGo(taken, pad.speed);
      }
      if (moves || pads) return ask();
      if (glide.goal === null) goal = null;
      hush.on = !!hand?.pulls;
      if (!hush.on) rest();
    };
    const ask = () => {
      hush.on = true;
      next ??= nextFrame(frame);
    };
    const letGo = (from: number, speed: number) => {
      glide.to(stopFor(stops, from, glide.at, speed), PULL.swipe, speed);
      ask();
    };

    const down = (e: PointerEvent) => {
      swallow = false;
      if (e.pointerType === "mouse" || !e.isPrimary) return;
      const moving = glide.goal !== null;
      if (moving) glide.put(glide.at);
      goal = pads = null;
      hand = { id: e.pointerId, x: e.clientX, y: e.clientY, from: glide.at, pulls: false, moving, edge: isEdge(e.clientX), pace: new Hand() };
      hand.pace.add(e.clientX, e.timeStamp);
    };
    const move = (e: PointerEvent) => {
      if (hand?.id !== e.pointerId) return;
      const [x, y] = [e.clientX - hand.x, e.clientY - hand.y];
      hand.pace.add(e.clientX, e.timeStamp);
      if (!hand.pulls) {
        if (Math.abs(x) < SLOP || Math.abs(x) < Math.abs(y)) return;
        hand.pulls = true;
        hand.x += Math.sign(x) * SLOP;
        box.setPointerCapture(e.pointerId);
        unpress();
      }
      glide.put(pulled(hand.from, hand.x - e.clientX, end));
      ask();
    };
    const up = (e: PointerEvent) => {
      if (hand?.id !== e.pointerId) return;
      const { from, pulls, moving, edge, pace } = hand;
      hand = null;
      if (pulls || moving) letGo(pulls ? from : glide.at, pulls && e.type === "pointerup" ? -pace.speed(e.timeStamp) : 0);
      swallow = pulls || moving;
      // The touch at the edge has been taken from the browser, so it makes no click of it.
      if (!swallow && edge && e.type === "pointerup") document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("button, a")?.click();
    };
    const click = (e: MouseEvent) => {
      if (!swallow || !e.detail) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const isEdge = (x: number) => WEBKIT && (x < EDGE || x > window.innerWidth - EDGE);
    const touch = (e: TouchEvent) => {
      if (e.cancelable && [...e.changedTouches].some((t) => isEdge(t.clientX))) e.preventDefault();
    };
    /** With the Tab key the focus can come to a card that is not on the screen. */
    const focus = (e: FocusEvent) => {
      const card = (e.target as Element).closest("li");
      if (!card || !(e.target as Element).matches(":focus-visible")) return;
      const { left, right } = card.getBoundingClientRect();
      if (left >= -1 && right <= window.innerWidth + 1) return;
      const at = stops[[...list.children].indexOf(card)];
      // An arrow key brings card and focus together.
      if (at === undefined || glide.goal === at) return;
      glide.to(at, PULL.click);
      goal = null;
      ask();
    };
    /** The browser has moved the box to show something in it. That is done here already. */
    const back = () => void (box.scrollLeft = 0);

    strip.current = {
      show(n, smooth) {
        // The cards or the window may be others than before.
        if (!smooth) measure();
        const at = stops[n];
        if (at === undefined) return;
        goal = pads = null;
        if (smooth && Math.abs(glide.at - at) >= 1) {
          goal = n;
          glide.to(at, PULL.click);
          return ask();
        }
        glide.put(at);
        place();
        rest();
      },
      get goal() {
        return goal;
      },
      swipe(by, at) {
        if (hand) return;
        const what = pad.turn(by, at);
        if (what === "ignore") return;
        if (what === "begin") {
          goal = null;
          taken = glide.at;
        }
        glide.put(Math.min(end, Math.max(0, glide.at + by)));
        pads = null;
        if (what === "let go") return letGo(taken, pad.speed);
        pads = { at: performance.now(), pictures: 0 };
        ask();
      },
    };
    measure();
    place();
    rest();
    box.addEventListener("pointerdown", down);
    box.addEventListener("pointermove", move);
    box.addEventListener("pointerup", up);
    box.addEventListener("pointercancel", up);
    box.addEventListener("click", click, true);
    box.addEventListener("touchstart", touch, { passive: false });
    box.addEventListener("focusin", focus);
    box.addEventListener("scroll", back);
    return () => {
      next?.();
      hush.on = false;
      box.removeEventListener("pointerdown", down);
      box.removeEventListener("pointermove", move);
      box.removeEventListener("pointerup", up);
      box.removeEventListener("pointercancel", up);
      box.removeEventListener("click", click, true);
      box.removeEventListener("touchstart", touch);
      box.removeEventListener("focusin", focus);
      box.removeEventListener("scroll", back);
    };
  }, [cards]);
  return strip;
}
