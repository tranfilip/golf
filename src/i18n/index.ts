import { useMemo } from "react";
import { useSettings } from "@/lib/settings";
import type { Lang, Units } from "@/lib/storage";
import cs from "./cs.json";
import en from "./en.json";

export type Key = keyof typeof cs;
const TEXTS: Record<Lang, Record<Key, string>> = { cs, en };
const YARDS = 1.0936133;
const MPH = 2.2369363;

type Params = Record<string, string | number>;

export function translate(lang: Lang, key: Key, params?: Params): string {
  const text = TEXTS[lang][key] ?? key;
  return params ? text.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? "")) : text;
}

export function formatDistance(metres: number, units: Units, lang: Lang): string {
  const v = units === "yd" ? metres * YARDS : metres;
  const n = v < 10 ? Math.round(v * 10) / 10 : Math.round(v);
  return `${n.toLocaleString(lang)} ${units}`;
}

export function useText() {
  const lang = useSettings((s) => s.lang);
  const units = useSettings((s) => s.units);
  return useMemo(() => {
    const rules = new Intl.PluralRules(lang);
    return {
      lang,
      units,
      t: (key: Key, params?: Params) => translate(lang, key, params),
      /** Picks the right plural form, Czech has three of them. */
      count(base: "holes" | "strokes", n: number) {
        const form = rules.select(n);
        return translate(lang, `${base}.${form === "one" || form === "few" ? form : "other"}`, { n });
      },
      distance: (metres: number) => formatDistance(metres, units, lang),
      wind: (speed: number) => (units === "yd" ? `${Math.round(speed * MPH)} mph` : `${Math.round(speed)} m/s`),
    };
  }, [lang, units]);
}
