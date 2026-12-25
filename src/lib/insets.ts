/** Pixels at the edges of the screen that belong to the camera, the clock and the round corners of a phone. */
export type Insets = { top: number; left: number; right: number };

/** Only style sheets know them, so a piece of the page that nobody sees is measured. */
export function readInsets(): Insets {
  const el = document.createElement("div");
  el.style.cssText = "position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left)";
  document.body.append(el);
  const { paddingTop, paddingLeft, paddingRight } = getComputedStyle(el);
  el.remove();
  const [top, left, right] = [paddingTop, paddingLeft, paddingRight].map((v) => parseFloat(v) || 0);
  return { top, left, right };
}
