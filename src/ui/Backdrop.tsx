"use client";

import { memo, useImperativeHandle, useRef, type Ref } from "react";
import { hush } from "@/lib/hush";
import { calm } from "@/lib/motion";
import { CUTS, pictureUrl, type Cut } from "@/lib/pictures";
import { FADE, Gallery, type Picture } from "./gallery";

const SOURCES = (Object.keys(CUTS) as Cut[]).filter((cut) => CUTS[cut].media);

/** A picture on the page or one that is still to come there. */
function pictureOf(box: HTMLElement, el: HTMLElement, there: boolean, ready: Promise<boolean>): Picture {
  let fade: Animation | null = null;
  const show = (on: boolean) => {
    el.style.opacity = on ? "1" : "0";
    fade?.cancel();
    fade = null;
  };
  const it = {
    ready,
    there,
    hang: () => void (el.parentNode ?? box.appendChild(el)),
    drop() {
      show(false);
      el.remove();
      // Whoever goes through many cards does not wait for the pictures of those he has left behind.
      if (!it.there) for (const part of el.querySelectorAll("source, img")) for (const name of ["srcset", "src"]) part.removeAttribute(name);
    },
    lift: (place: number) => void (el.style.zIndex = String(place)),
    show,
    fade(on: boolean, done: () => void) {
      if (calm()) return show(on), done();
      if (fade) fade.reverse();
      // Most of it happens at the beginning, so that the picture answers to the card at once.
      else fade = el.animate({ opacity: on ? [0, 1] : [1, 0] }, { duration: FADE, easing: "ease-out", fill: "both" });
      fade.onfinish = () => {
        show(on);
        done();
      };
    },
  };
  void ready.then((good) => (it.there = good));
  return it;
}

/** Fetches a picture and unpacks it. The browser picks the cut that fits, also when the screen is turned. */
function load(box: HTMLElement, name: string): Picture {
  const el = document.createElement("div");
  el.className = "view";
  const [sharp, soft] = [false, true].map((blurred) => put(el, name, blurred));
  // Without the blurred one the page looks good enough.
  const ready = Promise.all([sharp.decode(), soft.decode().catch(() => {})]).then(() => true, () => false);
  return pictureOf(box, el, false, ready);
}

function put(el: HTMLElement, name: string, soft: boolean): HTMLImageElement {
  const picture = document.createElement("picture");
  if (soft) picture.className = "soft";
  for (const cut of SOURCES) {
    const source = document.createElement("source");
    source.media = CUTS[cut].media!;
    source.srcset = pictureUrl(name, cut, soft);
    picture.append(source);
  }
  const img = document.createElement("img");
  img.alt = "";
  img.draggable = false;
  img.decoding = "async";
  picture.append(img);
  img.src = pictureUrl(name, "wide", soft);
  el.append(picture);
  return img;
}

/** Shows the picture of the first one of these courses and gets those of all others ready, the closest ones first. */
export type ShowBehind = (courses: readonly string[]) => void;

/**
 * The picture behind the home page. There is nothing in 3D here: it would take the time that the strip of cards needs, and on an iPhone
 * the picture of another course would come seconds after its card.
 * @param first the course that the page begins with, its picture comes with the page
 * @param ref   what shows another one. It is called in the middle of a swipe, so nothing of it goes through React
 */
export const Backdrop = memo(function Backdrop({ first, ref }: { first: string; ref: Ref<ShowBehind> }) {
  const box = useRef<HTMLDivElement>(null);
  const gallery = useRef<Gallery | null>(null);
  useImperativeHandle(ref, () => (courses) => {
    const el = box.current!;
    gallery.current ??= new Gallery((name) => load(el, name), first, pictureOf(el, el.querySelector<HTMLElement>(".view")!, true, Promise.resolve(true)), () => hush.on);
    gallery.current.show(courses);
  }, [first]);
  return (
    <div ref={box} className="backdrop" aria-hidden="true">
      <div className="view" style={{ opacity: 1 }}>
        {[false, true].map((soft) => (
          <picture key={String(soft)} className={soft ? "soft" : undefined}>
            {SOURCES.map((cut) => <source key={cut} media={CUTS[cut].media!} srcSet={pictureUrl(first, cut, soft)} />)}
            <img src={pictureUrl(first, "wide", soft)} alt="" fetchPriority="high" draggable={false} />
          </picture>
        ))}
      </div>
    </div>
  );
});
