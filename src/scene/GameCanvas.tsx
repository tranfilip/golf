"use client";

import { useEffect } from "react";
import { live } from "@/game/live";
import { loaded } from "@/game/loading";
import type { Place } from "@/game/prepare";
import { isAiming, useGame } from "@/game/store";
import { useWardrobe } from "@/lib/wardrobe";
import { onStage } from "./ahead";
import { Ball } from "./Ball";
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
import { sky } from "./skylight";
import { Slopes } from "./Slopes";
import { Rehearsal, Stage, useCrew, WarmUp } from "./Stage";
import { standIn } from "./standin";
import { Strike } from "./Strike";
import { Tracer } from "./Tracer";
import { Trees } from "./Trees";

/** Everything that belongs to one hole, shared by the game and the home page. */
export function Scenery({ world, terrain, decor, banks, lawn, models }: Place) {
  useEffect(() => onStage(models), [models]);
  return (
    <>
      <Sky world={world} terrain={terrain} decor={decor} />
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

/** While the player takes aim or only looks around, everybody stands still and it neither rains nor gets dark. */
const calm = () => {
  const { act, back, capped } = live.golfer;
  return useGame.getState().phase === "aim" && act === "address" && !back && !capped && !sky.turning && sky.rain < 0.01 && sky.snow < 0.01;
};

export function GameCanvas({ paused }: { paused: boolean }) {
  const place = useGame((s) => s.place);
  const crew = useCrew();
  return <Stage paused={paused} measure calm={calm}>{(place || crew) && <Hole {...(place ?? standIn())} real={!!place} />}</Stage>;
}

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
      {real ? (
        <>
          <Director world={world} terrain={terrain} />
          <WarmUp world={world} onShown={shown} onStep={shaders} />
        </>
      ) : <Rehearsal />}
    </>
  );
}
