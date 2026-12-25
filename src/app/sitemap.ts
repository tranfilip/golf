import type { MetadataRoute } from "next";
import { pathOf } from "@/lib/address";
import { courses, LANGS, SITE, versions } from "@/lib/meta";

/** The home page and all courses in both languages. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [undefined, ...courses.map((c) => c.id)].flatMap((id) => {
    const languages = Object.fromEntries(Object.entries(versions(id)).map(([lang, path]) => [lang, SITE + path]));
    return LANGS.map((lang) => ({ url: SITE + pathOf(lang, id), alternates: { languages } }));
  });
}
