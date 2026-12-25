"use client";

import { useEffect } from "react";
import { langOf, pathOf } from "@/lib/address";
import { useSettings } from "@/lib/settings";
import type { Lang } from "@/lib/storage";

/** The address and the title follow the language of the game, so that a copied link has its preview in it. The page stays as it is. */
export function useAddress(titles: Record<Lang, string>, course?: string): void {
  const ready = useSettings((s) => s.ready);
  const lang = useSettings((s) => s.lang);
  useEffect(() => {
    document.documentElement.lang = lang;
    if (!ready) return;
    const { pathname, search, hash } = window.location;
    if (langOf(pathname) !== lang) window.history.replaceState(null, "", pathOf(lang, course) + search + hash);
    const name = () => {
      if (document.title !== titles[lang]) document.title = titles[lang];
    };
    name();
    // The title that came with the page is put in once more, later than this.
    const watch = new MutationObserver(name);
    watch.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, [ready, lang, titles, course]);
}
