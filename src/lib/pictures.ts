/** The pictures of the courses on the home page. All of them are taken from the game in advance by scripts/render-previews.mjs. */
import { fileUrl } from "./files.ts";

/**
 * Cuts of the picture behind the page: for a screen held upright, for a phone held sideways, and for a large one. The camera stands a
 * little different for each of them. `page` is the size of the page that they are made for, `sharp` how many pixels of the picture there
 * are for one of it. The first one whose `media` fits is taken, the page needs only one of them.
 */
export const CUTS = {
  tall: { page: [430, 932], sharp: 2.5, media: "(max-aspect-ratio: 11/10)" },
  low: { page: [844, 390], sharp: 2.5, media: "(max-height: 540px)" },
  wide: { page: [1440, 810], sharp: 16 / 9, media: null },
} as const;
export type Cut = keyof typeof CUTS;

/** Where a picture lies without the mark in its name, see files.ts. Only the script that takes them needs that. */
export const picturePath = (name: string, cut: Cut, soft = false): string => `/img/home/${name}-${cut}${soft ? "-soft" : ""}.webp`;
/** @param soft the blurred copy of it, which lies over the picture behind the logo */
export const pictureUrl = (name: string, cut: Cut, soft = false): string => fileUrl(picturePath(name, cut, soft));
/** The blurred copies are made in advance, so that no browser has to blur anything: how far, in pixels of the page, and how many of their own pixels there are for one of it. */
export const SOFT = { blur: 5, sharp: 0.5 };

/** The picture on a card in two sizes, for screens with up to two and with three pixels for one of the page. A card is 340 pixels wide at most, but for the largest windows. */
export const CARD = { page: [340, 208], widths: [680, 1020] } as const;
export const cardPath = (name: string, width: (typeof CARD.widths)[number]): string => `/img/${name}${width === CARD.widths[0] ? "-small" : ""}.webp`;
export const cardUrl = (name: string, width: (typeof CARD.widths)[number]): string => fileUrl(cardPath(name, width));
