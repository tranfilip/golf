/** Texts of the game without React, so that the server can use them for the pages and their previews too. */
import type { Lang } from "@/lib/storage";
import cs from "./cs.json";
import en from "./en.json";

export type Key = keyof typeof cs;
const TEXTS: Record<Lang, Record<Key, string>> = { cs, en };

export type Params = Record<string, string | number>;

export function translate(lang: Lang, key: Key, params?: Params): string {
  const text = TEXTS[lang][key] ?? key;
  return params ? text.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? "")) : text;
}

const rules = { cs: new Intl.PluralRules("cs"), en: new Intl.PluralRules("en") };
/** Picks the right plural form, Czech has three of them. */
export function countOf(lang: Lang, base: "holes" | "strokes", n: number): string {
  const form = rules[lang].select(n);
  return translate(lang, `${base}.${form === "one" || form === "few" ? form : "other"}`, { n });
}
