/** The pictures behind the home page. All of them are taken from the game in advance by scripts/render-previews.mjs. */

/** The one that the page begins with, before a card has been picked. */
export const HERO = "hero";

/**
 * Cuts of each picture: for a screen held upright, for a phone held sideways, and for a large one. The camera stands a little different for
 * each of them. `page` is the size of the page that they are made for, `sharp` how many pixels of the picture there are for one of
 * it. The first one whose `media` fits is taken, the page needs only one of them.
 */
export const CUTS = {
  tall: { page: [430, 932], sharp: 2, media: "(max-aspect-ratio: 11/10)" },
  low: { page: [844, 390], sharp: 2, media: "(max-height: 540px)" },
  wide: { page: [1440, 810], sharp: 16 / 9, media: null },
} as const;
export type Cut = keyof typeof CUTS;

export const pictureUrl = (name: string, cut: Cut): string => `/img/home/${name}-${cut}.webp`;
