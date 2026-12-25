"use client";

import { useEffect } from "react";
import { useText } from "@/i18n";

export function Offline() {
  const { t, lang } = useText();
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return (
    <main className="notice">
      <h1>{t("offline.title")}</h1>
      <p>{t("offline.text")}</p>
      {/* Not a link of the router, which would ask the server first. */}
      <a className="btn" href="/">{t("offline.home")}</a>
    </main>
  );
}
