import "@fontsource/barlow/latin-500.css";
import "@fontsource/barlow/latin-ext-500.css";
import "@fontsource/barlow/latin-700.css";
import "@fontsource/barlow/latin-ext-700.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "@fontsource/barlow-condensed/latin-ext-700.css";
import "@fontsource/barlow-condensed/latin-800.css";
import "@fontsource/barlow-condensed/latin-ext-800.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import cs from "@/i18n/cs.json";
import { Press } from "@/ui/Press";
import { Speaker } from "@/ui/Speaker";

export const metadata: Metadata = {
  title: { default: `${cs["app.name"]}: golf na skutečných hřištích`, template: `%s | ${cs["app.name"]}` },
  description: cs["app.description"],
  appleWebApp: { capable: true, title: cs["app.name"], statusBarStyle: "default" },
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
        {children}
        <Press />
        <Speaker />
      </body>
    </html>
  );
}
