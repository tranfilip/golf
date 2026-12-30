import "@fontsource/barlow/latin-500.css";
import "@fontsource/barlow/latin-ext-500.css";
import "@fontsource/barlow/latin-700.css";
import "@fontsource/barlow/latin-ext-700.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "@fontsource/barlow-condensed/latin-ext-700.css";
import "@fontsource/barlow-condensed/latin-800.css";
import "@fontsource/barlow-condensed/latin-ext-800.css";
import "./globals.css";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import cs from "@/i18n/cs.json";
import { pageTitle, SITE } from "@/lib/meta";
import { KEEP_OFFER } from "@/lib/pwa";
import { APPLE, iconUrl } from "@/pwa/icons";
import { SPLASHES } from "@/pwa/splash";
import { Focus } from "@/ui/Focus";
import { Keeper } from "@/ui/Keeper";
import { Perf } from "@/ui/Perf";
import { Press } from "@/ui/Press";
import { Speaker } from "@/ui/Speaker";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: pageTitle("cs"), template: `%s | ${cs["app.name"]}` },
  description: cs["app.description"],
  // The game reaches up to the edges, also under the clock. Everything that can be touched keeps away from there, see --top in globals.css.
  appleWebApp: { capable: true, title: cs["app.name"], statusBarStyle: "black-translucent", startupImage: SPLASHES.map(({ url, media }) => ({ url, media })) },
  // Next.js only writes the name without "apple", and without this one iOS shows no picture while the game starts.
  other: { "apple-mobile-web-app-capable": "yes" },
  icons: { apple: APPLE.map((size) => ({ url: iconUrl("apple", size), sizes: `${size}x${size}`, type: "image/png" })) },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#bfe6ee",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="cs">
      <body>
        <script dangerouslySetInnerHTML={{ __html: KEEP_OFFER }} />
        {children}
        <Press />
        <Focus />
        <Speaker />
        <Keeper />
        <Perf />
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
