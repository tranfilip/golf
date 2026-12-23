/** Finds the part of the picture that no panel covers and moves the golfer into it. */
import type * as THREE from "three";
import { clamp } from "@/game/geom";

type Size = { width: number; height: number };
/** Middle of the free part and the height a person should have there, in pixels. */
export type Room = { x: number; y: number; tall: number };

export const PERSON = 1.65;

/**
 * @param head  pixels taken by the bar at the top
 * @param cap   largest share of the height of the picture a person may take
 * @param top   where the page starts on the screen, negative when it is scrolled
 */
export function findRoom(selector: string, size: Size, head: number, cap: number, top = 0): Room {
  const { width: w, height: h } = size;
  const box = document.querySelector(selector)?.getBoundingClientRect();
  if (!box?.width) return { x: w / 2, y: (h + head) / 2, tall: h * cap };
  const spots = [
    { x: box.left / 2, y: head + (h - head) * 0.55, wide: box.left, high: h - head },
    { x: w / 2, y: head + (box.top - top - head) * 0.54, wide: w, high: box.top - top - head },
  ].map((s) => ({ x: s.x, y: s.y, tall: Math.min(s.high * 0.72, s.wide * 0.85, h * cap) }));
  return spots[0].tall > spots[1].tall ? spots[0] : spots[1];
}

/** Distance from which a person appears as tall as the room allows. */
export const distanceFor = (room: Room, size: Size, fov: number, near = 4.6, far = 15) =>
  clamp((PERSON * size.height) / (2 * Math.tan((fov * Math.PI) / 360) * Math.max(1, room.tall)), near, far);

/** Slides the picture so that whatever the camera looks at ends up in the given place. */
export function slide(camera: THREE.PerspectiveCamera, size: Size, x: number, y: number): void {
  const [dx, dy] = [size.width / 2 - x, size.height / 2 - y];
  if (Math.abs(dx) + Math.abs(dy) < 0.5) {
    if (camera.view) camera.clearViewOffset();
  } else camera.setViewOffset(size.width, size.height, dx, dy, size.width, size.height);
}
