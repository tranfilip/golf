/** Icons of the installed game. All of them are the G of the logo, drawn by scripts/render-icons.ts. */
import { fileUrl } from "../lib/files.ts";

/** Sizes in pixels. The tile has round corners. */
export const ICONS = [48, 72, 96, 128, 144, 192, 256, 384, 512];
/** Colour up to the edges, Android cuts its own shape out of it. */
export const MASKABLE = [192, 512];
/** Home screen of an iPhone, of a large iPad and of the other ones. iOS rounds the corners by itself. */
export const APPLE = [180, 167, 152];

type Kind = "icon" | "maskable" | "apple";
/** Where it lies without the mark in its name, see src/lib/files.ts. */
export const iconPath = (kind: Kind, size: number) => `/icons/${kind}-${size}.png`;
export const iconUrl = (kind: Kind, size: number) => fileUrl(iconPath(kind, size));
