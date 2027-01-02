"use client";

import { memo, useEffect } from "react";
import { live } from "@/game/live";
import { loaded } from "@/game/loading";
import type { Place } from "@/game/prepare";
import { isAiming, useGame } from "@/game/store";
import { useWardrobe } from "@/lib/wardrobe";
import { onStage } from "./ahead";
import { Ball } from "./Ball";
import { CloudSea } from "./CloudSea";
import { Director } from "./Director";
import { Duo } from "./Duo";
import { Effects } from "./Effects";
import { Flora } from "./Flora";
import { Ground } from "./Ground";
import { Guide } from "./Guide";
import { Lawn } from "./Lawn";
import { Life } from "./Life";
import { Flag, Props } from "./Props";
import { Ripple } from "./Ripple";
import { Sky } from "./Sky";
import { Slopes } from "./Slopes";
import { Rehearsal, Stage, useCrew, WarmUp } from "./Stage";
import { standIn } from "./standin";
import { Steam } from "./Steam";
import { Strike } from "./Strike";
import { Tracer } from "./Tracer";
import { Trees } from "./Trees";

/** Everything that belongs to one hole, shared by the game and the home page. */
export function Scenery({ world, terrain, decor, banks, lawn, models }: Place) {
  useEffect(() => onStage(models), [models]);
  return (
    <>
      <Sky world={world} terrain={terrain} decor={decor} />
      <CloudSea world={world} />
      <Ground world={world} terrain={terrain} banks={banks} coarse={models.ground} />
      <Lawn terrain={terrain} lawn={lawn} />
      <Trees world={world} terrain={terrain} />
      <Flora plants={models.plants} tufts={models.tufts} theme={world.course.theme} />
      <Props world={world} terrain={terrain} decor={decor} models={models} />
      <Flag world={world} terrain={terrain} />
      <Life world={world} terrain={terrain} decor={decor} />
    </>
  );
}

/** From the moment the golfer stands over the ball until it lies still he has to be seen. */
const watched = () => {
  const { phase } = useGame.getState();
  return isAiming(phase) || phase === "tap" || phase === "swing" || phase === "flight" ? live.golfer : null;
};

/**
 * Whether nothing about the pictures may change, see pace.ts: always, but for the time while the camera flies over a new hole
 * and while golfer and cart are on their way to the ball. After the ball is in the cup the curtain comes soon enough.
 */
const played = () => {
  const { phase } = useGame.getState();
  return phase !== "intro" && phase !== "travel";
};

/** The page around it changes with every phase of a stroke. The scene looks at the game by itself, so it is not put together anew each time. */
export const GameCanvas = memo(function GameCanvas({ paused }: { paused: boolean }) {
  const place = useGame((s) => s.place);
  const crew = useCrew();
  return <Stage paused={paused} measure watched={played}>{(place || crew) && <Hole {...(place ?? standIn())} real={!!place} />}</Stage>;
});

const shown = () => useGame.getState().show();
const shaders = (share: number) => loaded("shaders", share);

/** @param real false for the stand-in that is there until the hole is. Golfer, cart and all shaders go from one to the other. */
function Hole({ real, ...place }: Place & { real: boolean }) {
  const { world, terrain } = place;
  const outfit = useWardrobe((s) => s.outfit);
  return (
    <>
      <Scenery {...place} />
      <Duo golfer={live.golfer} cart={live.cart} floor={terrain.floorAt} watched={watched} outfit={outfit} />
      <Guide terrain={terrain} />
      <Slopes world={world} terrain={terrain} />
      <Ball world={world} />
      <Tracer world={world} terrain={terrain} />
      <Effects />
      <Ripple world={world} terrain={terrain} />
      <Strike world={world} terrain={terrain} />
      <Steam world={world} />
      {real ? (
        <>
          <Director world={world} terrain={terrain} />
          <WarmUp world={world} played onShown={shown} onStep={shaders} />
        </>
      ) : <Rehearsal />}
    </>
  );
}
