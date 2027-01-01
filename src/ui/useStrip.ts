import { useLayoutEffect, useRef, type RefObject } from "react";
import { hush } from "@/lib/hush";
import { cardAt, flickedTo, stopsOf } from "./strip";

/**
 * When nothing has moved for so many milliseconds, the strip has come to rest. Newer browsers say so themselves. One that is still to run to a card
 * gets more time, a busy browser may begin with it late.
 */
const STILL = 110;
const LATE = 700;
/** Cards that follow each other faster than this only fly by, and after so many milliseconds without another one the last of them counts. */
const PASSING = 140;
const LANDED = 70;
/** A finger that has not moved for so long before it leaves has stopped the strip, in milliseconds, and the time over which its speed is evened out. */
const HELD = 60;
const EVEN = 30;

export type Strip = {
  /** The card in front right now, also in the middle of a swipe. */
  readonly front: number;
  /** Brings a card to the left edge. When it does not run there, the page is measured anew. */
  show(n: number, smooth: boolean): void;
  /** Something on the page may have got another size. Brings the card in front back to the left edge, but leaves a swipe alone that it does not concern. */
  sized(): void;
  /** Somebody has got hold of it. Where it was running to does not count any more. */
  take(): void;
};
type Hears = {
  /** Another card is in front, or is about to be. Comes in the middle of the swipe, so nothing may go through React here. */
  onFront(n: number): void;
  /** The strip stands still. */
  onRest(n: number): void;
};

/**
 * Listens to the strip of cards. The browser scrolls it, and it does so by itself: on an iPhone and a Mac that goes on without a single jerk
 * even while the page is busy. For that nobody may stand in its way. All listeners are passive, none of them changes the place of anything, and
 * nothing here runs with every picture but one line that writes down the time.
 *
 * Which card is in front is told by an IntersectionObserver that looks at a thin line through the middle of the first card. The two cards that
 * change get their attribute right here, and React hears of it only when the strip stands still.
 *
 * Whenever it stands still, and when somebody comes back to the page, the card in front has to be the one at the left edge. Browsers see to that
 * themselves, but not when something has come between, and only then it is put right here.
 * @param box the element that is scrolled. In it there is a list, with a slot for each card.
 */
export function useStrip(box: RefObject<HTMLElement | null>, hears: Hears): RefObject<Strip> {
  const told = useRef(hears);
  useLayoutEffect(() => {
    told.current = hears;
  });
  const strip = useRef<Strip>({ front: 0, show() {}, sized() {}, take() {} });
  useLayoutEffect(() => {
    const el = box.current!;
    const slots = el.firstElementChild!.children;
    let stops: number[] = [];
    /** What the stops have been measured with: the width of a card and of the strip. */
    let [width, wide] = [0, 0];
    let front = 0;
    /** The card it is running to by itself or has been put to. Until it is there, no other one counts. */
    let goal: number | null = null;
    let line: IntersectionObserver | null = null;
    /** The slot that lies under the line. */
    let under = 0;
    /** When it has moved last, and the timer that waits for it to stand still. */
    let moved = 0;
    let watch: ReturnType<typeof setTimeout> | undefined;
    /** When the last card came to the front, and the timer for one that may only fly by. */
    let crossed = -Infinity;
    let landing: ReturnType<typeof setTimeout> | undefined;
    /** The finger: whether there is one, its place, its time and its speed. */
    let [held, x, at, speed] = [false, 0, 0, 0];
    /** A mouse wheel or a trackpad moves it. Nobody can tell whether fingers still rest there, so the browser alone brings it to its place. */
    let turned = false;
    /** Where it stood when it was found beside its place, and whether it has been put right since somebody touched it. */
    let astray: number | null = null;
    let mended = false;

    const cardOf = (n: number) => slots[n]?.firstElementChild;
    const tell = () => told.current.onFront(front);
    const mark = (n: number) => {
      if (n === front || !slots[n]) return;
      cardOf(front)?.removeAttribute("data-active");
      cardOf(n)!.setAttribute("data-active", "true");
      front = n;
      clearTimeout(landing);
      const now = performance.now();
      const flies = now - crossed < PASSING;
      crossed = now;
      if (flies) landing = setTimeout(tell, LANDED);
      else tell();
    };
    const isAt = (n: number) => Math.abs(el.scrollLeft - (stops[n] ?? 0)) < 2;
    const rest = () => {
      clearTimeout(watch);
      watch = undefined;
      const n = goal ?? cardAt(stops, el.scrollLeft, front);
      if (!held && !turned && !mended && !isAt(n)) {
        // A page that has been busy may hear late that it still moves, so it has to be found at the same place twice.
        if (astray !== el.scrollLeft) {
          astray = el.scrollLeft;
          watch = setTimeout(look, STILL);
          return;
        }
        mended = true;
        return put(n);
      }
      astray = null;
      if (isAt(n)) mended = false;
      hush.on = false;
      goal = null;
      mark(cardAt(stops, el.scrollLeft, front));
      told.current.onRest(front);
    };
    const isThere = () => goal === null || isAt(goal);
    const look = () => {
      const left = held ? STILL : (isThere() ? STILL : LATE) - (performance.now() - moved);
      if (left > 0) watch = setTimeout(look, left);
      else rest();
    };
    const wait = () => {
      if (watch) return;
      hush.on = true;
      watch = setTimeout(look, STILL);
    };
    const scroll = () => {
      moved = performance.now();
      wait();
    };
    /** Puts a card to the left edge at once, and looks later whether it is still there: browsers have their own idea of it after a change of sizes. */
    const put = (n: number) => {
      goal = n;
      mark(n);
      if (Math.abs(el.scrollLeft - (stops[n] ?? 0)) >= 1) el.scrollTo({ left: stops[n], behavior: "instant" });
      scroll();
    };
    /** A run that has been replaced by a longer one ends as well, but not where the strip is meant to stop. */
    const ended = () => void (watch && !held && isThere() && rest());

    /** Only here the page is asked for its measures. */
    const measure = () => {
      line?.disconnect();
      width = slots[0]?.getBoundingClientRect().width ?? 0;
      wide = el.clientWidth;
      stops = stopsOf(slots.length, width, Math.max(0, el.scrollWidth - wide));
      if (!width || !wide) return;
      const middle = parseFloat(getComputedStyle(el).scrollPaddingLeft) + width / 2;
      const numbers = new Map([...slots].map((slot, n) => [slot, n]));
      line = new IntersectionObserver(
        (entries) => {
          for (const e of entries) if (e.isIntersecting) under = numbers.get(e.target)!;
          // The line has a width, so a card may be told about a pixel too early.
          if (goal === null && watch) mark(cardAt(stops, el.scrollLeft + 2 * Math.sign(under - front), front));
        },
        { root: el, rootMargin: `0px ${middle + 1 - wide}px 0px ${-middle}px` },
      );
      for (const slot of slots) line.observe(slot);
    };

    const down = (e: TouchEvent) => {
      goal = null;
      turned = mended = false;
      if (e.touches.length > 1) return;
      [held, x, at, speed] = [true, e.touches[0].clientX, e.timeStamp, 0];
    };
    const move = (e: TouchEvent) => {
      const { clientX } = e.touches[0];
      const past = e.timeStamp - at;
      if (past <= 0) return;
      speed += ((x - clientX) / past - speed) * Math.min(1, past / EVEN);
      x = clientX;
      at = e.timeStamp;
    };
    const up = (e: TouchEvent) => {
      if (e.touches.length) return;
      held = false;
      // The finger has held it still beside its place for so long that it counted as resting. The browser brings it there now, and if not, it is done here.
      if (!watch && !isAt(front)) scroll();
      if (!watch || e.type !== "touchend" || e.timeStamp - at > HELD) return;
      const n = flickedTo(stops, el.scrollLeft, speed);
      // A long way with the finger may have brought another card already, and the flick only brings it to its place.
      if (n !== null && (speed > 0 ? n > front : n < front)) mark(n);
    };

    /** Whatever has happened while nobody saw the page: there is no finger any more, and a run may have ended anywhere. */
    const back = () => {
      if (document.hidden || !slots.length || !el.clientWidth) return;
      held = turned = mended = false;
      if (!isAt(front)) strip.current.show(front, false);
    };

    strip.current = {
      get front() {
        return front;
      },
      take() {
        goal = null;
        turned = true;
      },
      sized() {
        // Without any courses there is nothing to be seen of it.
        if (!slots.length || !el.clientWidth) return;
        const same = el.clientWidth === wide && slots[0].getBoundingClientRect().width === width;
        if (!same || !(watch || held)) strip.current.show(front, false);
      },
      show(n, smooth) {
        turned = mended = false;
        if (!smooth) {
          measure();
          // The cards may be others than before.
          for (let i = 0; i < slots.length; i++) if (cardOf(i)!.hasAttribute("data-active") !== (i === n)) cardOf(i)!.toggleAttribute("data-active", i === n);
          front = n;
          goal = null;
          if (Math.abs(el.scrollLeft - (stops[n] ?? 0)) >= 1) put(n);
          return;
        }
        if (stops[n] === undefined) return;
        goal = n;
        mark(n);
        if (Math.abs(el.scrollLeft - stops[n]) < 1) return rest();
        el.scrollTo({ left: stops[n], behavior: "smooth" });
        scroll();
      },
    };
    const how = { passive: true };
    el.addEventListener("scroll", scroll, how);
    el.addEventListener("scrollend", ended, how);
    el.addEventListener("touchstart", down, how);
    el.addEventListener("touchmove", move, how);
    el.addEventListener("touchend", up, how);
    el.addEventListener("touchcancel", up, how);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("pageshow", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("pageshow", back);
      line?.disconnect();
      clearTimeout(watch);
      clearTimeout(landing);
      hush.on = false;
      el.removeEventListener("scroll", scroll);
      el.removeEventListener("scrollend", ended);
      el.removeEventListener("touchstart", down);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", up);
      el.removeEventListener("touchcancel", up);
    };
  }, [box]);
  return strip;
}
