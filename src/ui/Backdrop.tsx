"use client";

import { memo, useEffect, useRef } from "react";
import { calm } from "@/lib/motion";
import { CUTS, HERO, pictureUrl, type Cut } from "@/lib/pictures";
import { quiet, settled } from "@/lib/quiet";
import { FADE, Gallery, type Picture } from "./gallery";

const SOURCES = (Object.keys(CUTS) as Cut[]).filter((cut) => CUTS[cut].media);

/** A picture on the page or one that is still to come there. The browser picks the cut that fits, also when the screen is turned. */
function pictureOf(box: HTMLElement, img: HTMLImageElement, ready: Promise<boolean>): Picture {
  const el = img.closest("picture")!;
  let fade: Animation | null = null;
  const show = (on: boolean) => {
    el.style.opacity = on ? "1" : "0";
    fade?.cancel();
    fade = null;
  };
  return {
    ready,
    get hangs() {
      return !!el.parentNode;
    },
    hang: () => void (el.parentNode ?? box.appendChild(el)),
    drop() {
      show(false);
      // The first one belongs to React, but nobody has to paint it any more.
      if (img.dataset.hero === undefined) el.remove();
      else el.style.display = "none";
    },
    lift: (place) => void (el.style.zIndex = String(place)),
    show,
    fade(on, done) {
      if (calm()) return show(on), done();
      if (fade) fade.reverse();
      else fade = el.animate({ opacity: on ? [0, 1] : [1, 0] }, { duration: FADE, easing: "ease-in-out", fill: "both" });
      fade.onfinish = () => {
        show(on);
        done();
      };
    },
  };
}

function load(box: HTMLElement, name: string): Picture {
  const el = document.createElement("picture");
  for (const cut of SOURCES) {
    const source = document.createElement("source");
    source.media = CUTS[cut].media!;
    source.srcset = pictureUrl(name, cut);
    el.append(source);
  }
  const img = document.createElement("img");
  img.alt = "";
  img.draggable = false;
  img.decoding = "async";
  el.append(img);
  img.src = pictureUrl(name, "wide");
  return pictureOf(box, img, img.decode().then(() => true, () => false));
}

/**
 * The picture behind the home page. There is nothing in 3D here: it would take the time that the strip of cards needs, and on an iPhone
 * the picture of another course would come seconds after its card.
 * @param course the picked course, null before the first pick
 * @param around the courses whose cards are the closest ones, they are likely to come next
 */
export const Backdrop = memo(function Backdrop({ course, around }: { course: string | null; around: readonly string[] }) {
  const box = useRef<HTMLDivElement>(null);
  const hero = useRef<HTMLImageElement>(null);
  const gallery = useRef<Gallery | null>(null);
  const it = () => (gallery.current ??= new Gallery((name) => load(box.current!, name), pictureOf(box.current!, hero.current!, Promise.resolve(true)), settled));
  useEffect(() => {
    if (course) void it().show(course);
  }, [course]);
  useEffect(() => void it().keep(around, quiet), [around]);
  return (
    <div ref={box} className="backdrop" aria-hidden="true">
      <picture style={{ opacity: 1 }}>
        {SOURCES.map((cut) => <source key={cut} media={CUTS[cut].media!} srcSet={pictureUrl(HERO, cut)} />)}
        <img ref={hero} data-hero="" src={pictureUrl(HERO, "wide")} alt="" fetchPriority="high" draggable={false} />
      </picture>
    </div>
  );
});
