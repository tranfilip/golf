import type { MetadataRoute } from "next";
import cs from "@/i18n/cs.json";
import { ICONS, iconUrl, MASKABLE } from "@/pwa/icons";

const png = (kind: "icon" | "maskable", size: number) => ({ src: iconUrl(kind, size), sizes: `${size}x${size}`, type: "image/png", purpose: kind === "icon" ? ("any" as const) : ("maskable" as const) });

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: cs["app.name"],
    short_name: cs["app.name"],
    description: cs["app.description"],
    lang: "cs",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#bfe6ee",
    theme_color: "#bfe6ee",
    categories: ["games", "sports"],
    icons: [
      ...ICONS.map((size) => png("icon", size)),
      ...MASKABLE.map((size) => png("maskable", size)),
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  };
}
