"use client";

import { useEffect } from "react";
import { startPwa } from "@/lib/pwa";

/** Keeps the game on the device and watches for a new version and for the offer to install it. */
export function Keeper() {
  useEffect(startPwa, []);
  return null;
}
