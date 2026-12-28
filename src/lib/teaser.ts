/**
 * The picture of a hole on a hill below the logo: on the loading screen, see `Loading` in src/ui/Play.tsx, and on the pictures that iOS shows
 * while the installed game starts, see scripts/render-icons.ts. All in points, seen from the middle of the cup.
 * The hill and the place of the cup on it are in both of them and have to stay the same.
 */
export const LOGO = {
  /** Width of the line around the letters, on the drawing that is 1127.69 wide. Outfit has no stronger cut, and it is too light to lie on a picture. */
  bold: 9,
  /** How far the edge below the letters reaches. */
  edge: 4,
};
export const CUP = { rx: 17, ry: 6 };
/** The stick stands in the cup, the cloth flies at its top. */
export const STICK = "M-2 0V-118a2 2 0 0 1 4 0V0Z";
export const CLOTH = "M2 -117L50 -100L2 -83Z";
export const BALL = 16;
