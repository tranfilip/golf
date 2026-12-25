import type { Metadata } from "next";
import cs from "@/i18n/cs.json";
import { Offline } from "@/ui/Offline";

export const metadata: Metadata = { title: cs["offline.title"], robots: { index: false } };

/** Shown by the service worker in place of a page that is not on the device. */
export default function Page() {
  return <Offline />;
}
