"use client";

import type { ReactNode } from "react";
import { PageLang } from "@/i18n";

export default function EnglishLayout({ children }: { children: ReactNode }) {
  return <PageLang.Provider value="en">{children}</PageLang.Provider>;
}
