import "@fontsource-variable/nunito/wght.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import cs from "@/i18n/cs.json";
import { Press } from "@/ui/Press";

export const metadata: Metadata = {
  title: { default: `${cs["app.name"]}: golf na českých hřištích`, template: `%s | ${cs["app.name"]}` },
  description: cs["app.description"],
  appleWebApp: { capable: true, title: cs["app.name"], statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#a6e6ea",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="cs">
      <body>
        {children}
        <Press />
      </body>
    </html>
  );
}
