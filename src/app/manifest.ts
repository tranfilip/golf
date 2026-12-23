import type { MetadataRoute } from "next";
import cs from "@/i18n/cs.json";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: cs["app.name"],
    short_name: cs["app.name"],
    description: cs["app.description"],
    start_url: "/",
    display: "fullscreen",
    orientation: "any",
    background_color: "#a6e6ea",
    theme_color: "#a6e6ea",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
