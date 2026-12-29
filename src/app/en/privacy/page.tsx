import type { Metadata } from "next";
import { PRIVACY } from "@/i18n/privacy";
import { privacyOf } from "@/lib/address";
import { Paper } from "@/ui/Paper";

export const metadata: Metadata = {
  title: PRIVACY.en.title,
  alternates: { canonical: privacyOf("en"), languages: { cs: privacyOf("cs"), en: privacyOf("en") } },
};

export default function Page() {
  return <Paper lang="en" />;
}
