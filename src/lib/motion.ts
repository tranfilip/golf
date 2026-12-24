/** Whether the player has asked the system for less movement. */
export const calm = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
