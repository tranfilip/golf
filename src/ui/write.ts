/**
 * Numbers that change while something moves. They are written straight into the page, without React, and only when there is
 * something else to be read. The text stays the same piece of the page, only its letters change.
 * @param el    says nothing but this
 * @param text  what is written for so many metres
 * @param shown the number in it, so that the letters are put together only when it is another one
 * @returns writes it
 */
export function write(el: HTMLElement, text: (metres: number) => string, shown: (metres: number) => number): (metres: number) => void {
  if (el.childNodes.length !== 1 || el.firstChild!.nodeType !== Node.TEXT_NODE) el.textContent = " ";
  const letters = el.firstChild as Text;
  let last = NaN;
  return (metres) => {
    const now = shown(metres);
    if (now === last) return;
    last = now;
    const all = text(metres);
    if (letters.data !== all) letters.data = all;
  };
}
