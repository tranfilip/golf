/** Addresses of the pages. Every page has one for each language, so that a link brings a preview in the language of whoever sent it. */
import type { Lang } from "./storage";

/** Address of the home page, or of a course. */
export const pathOf = (lang: Lang, course?: string): string => (lang === "en" ? "/en" : "") + (course ? `/hra/${course}` : "") || "/";

/** Language of an address. */
export const langOf = (path: string): Lang => (/^\/en(\/|$)/.test(path) ? "en" : "cs");
