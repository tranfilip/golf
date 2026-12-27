import { createContext, useContext, useMemo } from "react";
import { useSettings } from "@/lib/settings";
import type { Lang, Units } from "@/lib/storage";
import { countOf, translate, type Key, type Params } from "./text";

export { translate, type Key } from "./text";

const YARDS = 1.0936133;
const MPH = 2.2369363;

/** Making one of these takes longer than a whole picture may take on a phone, and distances change with every picture while the player aims. */
const numbers = new Map<Lang, Intl.NumberFormat>();
function numberIn(lang: Lang): Intl.NumberFormat {
  let format = numbers.get(lang);
  if (!format) numbers.set(lang, (format = new Intl.NumberFormat(lang)));
  return format;
}

/** The number that is shown for a distance. */
function shownOf(metres: number, units: Units): number {
  const v = units === "yd" ? metres * YARDS : metres;
  return v < 10 ? Math.round(v * 10) / 10 : Math.round(v);
}
export function formatDistance(metres: number, units: Units, lang: Lang): string {
  return `${numberIn(lang).format(shownOf(metres, units))} ${units}`;
}

/** Language of the address. A page is built in it and shows it until the settings of the player are known. */
export const PageLang = createContext<Lang>("cs");

export function useText() {
  const page = useContext(PageLang);
  const lang = useSettings((s) => (s.ready ? s.lang : page));
  const units = useSettings((s) => s.units);
  return useMemo(() => {
    return {
      lang,
      units,
      t: (key: Key, params?: Params) => translate(lang, key, params),
      count: (base: "holes" | "strokes", n: number) => countOf(lang, base, n),
      distance: (metres: number) => formatDistance(metres, units, lang),
      shown: (metres: number) => shownOf(metres, units),
      wind: (speed: number) => (units === "yd" ? `${Math.round(speed * MPH)} mph` : `${Math.round(speed)} m/s`),
    };
  }, [lang, units]);
}
