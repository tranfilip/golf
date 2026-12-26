"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useText } from "@/i18n";
import { pathOf } from "@/lib/address";

export default function NotFound() {
  const { t, lang } = useText();
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return (
    <main className="notice">
      <h1>{t("notFound")}</h1>
      <Link className="btn" href={pathOf(lang)}>{t("done.home")}</Link>
    </main>
  );
}
