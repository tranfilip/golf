/** Pictures that an iPhone or an iPad shows while the installed game starts. iOS takes only one that fits the screen to the pixel. */
import { fileUrl } from "../lib/files.ts";

/** Width and height of the screens in points and the pixels of a point. */
const SCREENS = [
  // iPhones
  [320, 568, 2], [375, 667, 2], [375, 812, 3], [390, 844, 3], [393, 852, 3], [402, 874, 3], [414, 736, 3],
  [414, 896, 2], [414, 896, 3], [420, 912, 3], [428, 926, 3], [430, 932, 3], [440, 956, 3],
  // iPads
  [744, 1133, 2], [768, 1024, 2], [810, 1080, 2], [820, 1180, 2], [834, 1112, 2], [834, 1194, 2], [834, 1210, 2],
  [1024, 1366, 2], [1032, 1376, 2],
] as const;

/** `path` is where it lies without the mark in its name, see src/lib/files.ts. `scale` says how many pixels a point has, `width` and `height` are the pixels of the picture. */
export type Splash = { path: string; url: string; media: string; width: number; height: number; scale: number };

export const SPLASHES: Splash[] = SCREENS.flatMap(([w, h, scale]) =>
  (["portrait", "landscape"] as const).map((way) => {
    const [width, height] = way === "portrait" ? [w * scale, h * scale] : [h * scale, w * scale];
    // iOS always gives the size of the device as if it was held upright.
    const media = `screen and (device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${scale}) and (orientation: ${way})`;
    const path = `/splash/${width}x${height}.png`;
    return { path, url: fileUrl(path), media, width, height, scale };
  }),
);
