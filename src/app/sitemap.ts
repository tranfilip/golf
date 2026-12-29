import type { MetadataRoute } from "next";
import { pathOf, privacyOf } from "@/lib/address";
import { courses, LANGS, SITE, versions } from "@/lib/meta";

/** The home page, all courses and the page about personal data in both languages. */
export default function sitemap(): MetadataRoute.Sitemap {
  const pages = [undefined, ...courses.map((c) => c.id)].flatMap((id) => {
    const languages = Object.fromEntries(Object.entries(versions(id)).map(([lang, path]) => [lang, SITE + path]));
    return LANGS.map((lang) => ({ url: SITE + pathOf(lang, id), alternates: { languages } }));
  });
  const languages = Object.fromEntries(LANGS.map((lang) => [lang, SITE + privacyOf(lang)]));
  return [...pages, ...LANGS.map((lang) => ({ url: SITE + privacyOf(lang), alternates: { languages } }))];
}
