"use client";

import { useMemo } from "react";
import type { Outfit } from "@/game/outfit";
import type { CartState, GolferState } from "@/game/trip";
import { Cart } from "./Cart";
import { Golfer } from "./golfer/Golfer";
import { Headcovers, newHold } from "./Headcovers";

type Props = { golfer: GolferState; cart: CartState; floor(x: number, y: number): number; watched?(): { x: number; y: number } | null; outfit: Outfit };

/** The golfer and his cart, and the headcovers that go from one to the other. */
export function Duo({ golfer, cart, floor, watched, outfit }: Props) {
  const hold = useMemo(newHold, []);
  return (
    <>
      <Golfer state={golfer} cart={cart} floor={floor} outfit={outfit} hold={hold} />
      <Cart state={cart} floor={floor} watched={watched} outfit={outfit} hold={hold} />
      <Headcovers hold={hold} state={golfer} floor={floor} outfit={outfit} />
    </>
  );
}
