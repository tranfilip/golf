"use client";

import { createRoot, extend, useFrame, useThree, type ReconcilerRoot } from "@react-three/fiber";
import { Component, createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { early, frameTime, onFrame, type Frame } from "@/game/frames";
import { report } from "@/lib/report/trap";
import { holdClock, live } from "@/game/live";
import type { OnStep } from "@/game/packing";
import { C } from "@/game/palette";
import { crew } from "@/game/prepare";
import { sound } from "@/game/sound";
import type { HoleWorld } from "@/game/world";
import { useSettings } from "@/lib/settings";
import { hush } from "@/lib/hush";
import { INSIDE, show } from "@/lib/inside";
import { watcher, type Turn } from "@/lib/watcher";
import { chip, finish, renderer } from "./chip";
import { load } from "./film";
import { pace } from "./pace";
import { bend, budgetFor, cover, DETAIL, detail, forgetLevel, isCovered, Judge, levelNow, proof, setBudget, sizeOf, soften, useLevel, useQuality } from "./quality";
import { letGo, sampleAnchors, takeTurns } from "./resident";
import { drawn, trial } from "./trial";
import { rehearse, warmUp } from "./warmup";
import { freshNow, shadersNow } from "./watch";

// All that the scenes put together in JSX, everything else comes to them ready made.
extend({ Mesh: THREE.Mesh, Group: THREE.Group });
if (INSIDE) show({ live, pace, chip, detail, bend, cover, trial, early, DETAIL, isCovered, settings: useSettings });

/**
 * Listens to how fast the pictures come. The level of detail to begin with has been found behind the loading screen, see
 * warmup.ts, from here on it is only ever lowered. On the home page nothing is tried out. See `Judge`. Before it comes to
 * that, fewer pixels may be enough, see pace.ts. Both would mean another canvas, so while a hole is being played that is only
 * for devices on which it could not be played otherwise.
 */
function Pacer({ measure, paused }: { measure: boolean; paused: boolean }) {
  const auto = useSettings((s) => s.quality === "auto");
  const judge = useRef<Judge | null>(null);
  useEffect(() => void (judge.current = null), [auto, measure]);
  useEffect(() => forgetLevel, []);
  // Before everybody else, they all want to know how much there is to be drawn.
  useFrame((_, dt) => soften(paused ? 0 : dt), -2);
  useFrame(() => {
    // How long the pictures really take, not the even steps that everything moves by.
    const { took: dt } = pace;
    if (!auto || isCovered() || !pace.full) return;
    const { measured, found } = useQuality.getState();
    const now = levelNow();
    if (measure) proof.look(dt, pace.scale === 1);
    if (pace.open || pace.hold) return;
    // Between two holes the level may have become another one.
    if (judge.current?.at !== now) judge.current = new Judge(now, measure && !measured, now);
    const j = judge.current;
    const level = j.look(dt);
    const done = measure && !measured && j.settled;
    if (level !== now || done) found(level, done);
  });
  return null;
}

/** Milliseconds that all the drawing of this turn has taken. Only counted for the hidden panel. */
let drawing = 0;
let clocked: THREE.WebGLRenderer | null = null;
/** Gets ready to tell the hidden panel about a turn of the display. */
function listen(at: number): Pick<Turn, "at" | "began" | "made"> {
  const gl = renderer();
  if (clocked !== gl) {
    clocked = gl;
    const { render } = gl;
    gl.render = (scene, camera) => {
      const from = performance.now();
      render.call(gl, scene, camera);
      drawing += performance.now() - from;
    };
  }
  drawing = 0;
  watcher.scene = true;
  const { programs, memory } = gl.info;
  return { at, began: performance.now(), made: { shaders: programs?.length ?? 0, maps: memory.textures, shapes: memory.geometries } };
}
/** Tells the panel, see ui/PerfPanel.tsx. */
function tell(turn: ReturnType<typeof listen>, first: boolean, painted: boolean, { time, tick }: Frame, { x, y, z }: THREE.Vector3): void {
  const { info, domElement: canvas } = renderer();
  const { calls, triangles } = info.render;
  const work = performance.now() - turn.began;
  const { ball } = live;
  watcher.scene = false;
  watcher.turn!({ ...turn, first, painted, full: pace.full, work, drawing, calls, triangles, scale: pace.scale, limit: pace.limit, change: pace.last, dots: renderer().getPixelRatio(), size: [canvas.width, canvas.height], level: levelNow(), fresh: freshNow(), late: shadersNow(renderer()).late, time, tick, camera: [x, y, z], ball: [ball.x, ball.y, ball.z] });
  // What goes into one picture is drawn in several goes, and all of them count.
  info.autoReset = false;
  info.reset();
}

/**
 * Draws one picture after the other, one with every turn of the display. Something always moves: the flag, the grass, the
 * water, the birds. See pace.ts for how large they are, and frames.ts for the time they show.
 * @param sharp   pixels of the picture for one pixel of the page when the device can keep up
 * @param watched whether the player is watching something so closely that nothing about the pictures may change
 * @param curtain whether there is something in front of the scene while it gets ready. Its pictures belong to warmup.ts alone then.
 */
function Run({ paused, sharp, watched, curtain }: { paused: boolean; sharp: number; watched?(): boolean; curtain: boolean }) {
  const get = useThree((s) => s.get);
  const level = useLevel();
  useLayoutEffect(() => {
    pace.onBudget = (pixels) => setBudget(level, pixels);
    pace.reset(budgetFor(level));
  }, [level]);
  // Back on the home page there is no scene. What the last hole has told is kept there for the next game.
  useLayoutEffect(() => () => pace.leave(), []);
  const full = useRef(sharp);
  useLayoutEffect(() => void (full.current = sharp), [sharp]);
  useLayoutEffect(() => {
    if (paused) return;
    let before = frameTime();
    let first = true;
    pace.skipOne();
    const turn = (frame: Frame) => {
      const { stamp, turn: now, slipped, time } = frame;
      holdClock(hush.on, "hush");
      if (hush.on || (curtain && isCovered())) {
        pace.skipOne();
        before = time;
        first = true;
        return;
      }
      const seen = watcher.turn && listen(stamp);
      pace.hold = !!watched?.();
      // With a part of the picture left out or another size of it, the pictures say nothing about the game.
      if (trial.dots !== null || trial.off.size) pace.rest();
      const painted = pace.turn(now / 1000, slipped);
      if (painted) paint(time);
      if (seen) tell(seen, first, painted, frame, get().camera.position);
      first = false;
    };
    let dt = 0;
    const picture = () => {
      const { clock, advance } = get();
      advance(clock.elapsedTime + dt);
      finish(renderer());
    };
    const paint = (now: number) => {
      const { viewport, setDpr } = get();
      // Right before a picture, so that nobody ever sees the empty canvas.
      const dots = trial.dots ?? full.current * pace.scale;
      if (viewport.dpr !== dots) setDpr(dots);
      dt = Math.max(0, now - before) / 1000;
      before = now;
      if (!watcher.turn) return picture();
      drawn(renderer(), picture);
      finish(renderer());
    };
    // The panel wants to know what a picture costs.
    trial.draw = () => {
      paint(before);
      pace.rest();
    };
    // The page comes first, what it does is small.
    const stop = onFrame(turn, 1);
    return () => {
      stop();
      // Whatever waits for a quiet moment may go on.
      pace.hold = false;
      trial.draw = null;
      holdClock(false, "hush");
    };
  }, [paused, watched, curtain, get]);
  return null;
}

/** Whether the scene has shown something already, and what to call when it can. */
const Warm = createContext<{ warm: boolean; warmed(): void }>({ warm: false, warmed() {} });
const ignore = () => {};

/**
 * Gets a hole ready to be looked at, and only then it is shown.
 * @param played whether the hole is going to be played. Then nothing at all may be new to the graphics chip later on.
 */
export function WarmUp({ world, played = false, onShown, onStep = ignore }: { world: HoleWorld; played?: boolean; onShown(): void; onStep?: OnStep }) {
  const get = useThree((s) => s.get);
  const { warm, warmed } = useContext(Warm);
  const first = useRef(!warm);
  useEffect(() => {
    let gone = false;
    cover(true);
    void warmUp(get, first.current, played ? world : null, () => gone, onStep).catch((error) => (console.error(error), report(error, "warmUp"))).then(() => {
      if (gone) return;
      first.current = false;
      warmed();
      onShown();
      shadersNow(renderer());
      cover(false);
    });
    return () => void (gone = true);
  }, [get, world, played, warmed, onShown, onStep]);
  // Before the next picture, which may come before the effects above are over. Nobody would have seen it behind the curtain,
  // but it would have drawn the new hole with all that is not ready yet, and as if it was being played.
  useLayoutEffect(() => {
    cover(true);
    return letGo;
  }, [world]);
  useFrame(takeTurns, -2);
  return <Samples />;
}

/** One of each kind of anchor, see resident.ts. */
function Samples() {
  const all = useMemo(sampleAnchors, []);
  return all.map((o) => <primitive key={o.uuid} object={o} />);
}

/** Everything on stage is only a stand-in, but the shaders are the real ones. */
export function Rehearsal() {
  const get = useThree((s) => s.get);
  useEffect(() => {
    let gone = false;
    // Whatever goes wrong here goes wrong again with the real hole, and is told then.
    void rehearse(get, () => gone).catch(ignore);
    return () => void (gone = true);
  }, [get]);
  return <Samples />;
}

/** Whether golfer, cart and noise are there. */
export function useCrew(): boolean {
  const [there, setThere] = useState(false);
  useEffect(() => {
    let gone = false;
    void crew.then(() => !gone && setThere(true));
    return () => void (gone = true);
  }, []);
  return there;
}

/** A resting scene is drawn once more when the screen is turned or another level of detail is picked, otherwise the picture would be gone or an old one. */
function Repaint({ paused, onArea }: { paused: boolean; onArea(area: number): void }) {
  const size = useThree((s) => s.size);
  const sharp = useThree((s) => s.viewport.dpr);
  const advance = useThree((s) => s.advance);
  const get = useThree((s) => s.get);
  const level = useLevel();
  useEffect(() => onArea(size.width * size.height), [size, onArea]);
  useEffect(() => {
    if (paused) advance(get().clock.elapsedTime);
  }, [paused, size, sharp, level, advance, get]);
  return null;
}

/** Hands a mistake in the scene over to the page around it. */
class Net extends Component<{ onError(error: unknown): void; children: ReactNode }> {
  state = { torn: false };
  static getDerivedStateFromError = () => ({ torn: true });
  componentDidCatch(error: unknown) {
    this.props.onError(error);
  }
  render() {
    return this.state.torn ? null : this.props.children;
  }
}

type Size = { width: number; height: number; top: number; left: number };

/** Size of an element on the page, null until it has one. */
function useSize(box: { current: HTMLElement | null }): Size | null {
  const [size, setSize] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const look = () => {
      const { width, height, top, left } = box.current!.getBoundingClientRect();
      if (!width || !height) return;
      setSize((s) => (s?.width === width && s.height === height && s.top === top && s.left === left ? s : { width, height, top, left }));
    };
    look();
    const watch = new ResizeObserver(look);
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, [box]);
  return size;
}

/**
 * Canvas with the settings all scenes share. While it is paused or in a hidden tab, the clock of the game stands still.
 * The canvas and its renderer go from scene to scene, see chip.ts.
 * @param measure whether this is the game itself, where the level of detail is watched closely in the first seconds
 * @param watched whether the player is watching something so closely that nothing about the pictures may change, see `Run`
 */
export function Stage({ paused, measure = false, watched, children }: { paused: boolean; measure?: boolean; watched?(): boolean; children: ReactNode }) {
  useEffect(() => {
    const hold = () => holdClock(paused || document.hidden);
    hold();
    if (paused) {
      sound.cart(0);
      sound.roll(null);
    }
    document.addEventListener("visibilitychange", hold);
    return () => {
      document.removeEventListener("visibilitychange", hold);
      holdClock(false);
    };
  }, [paused]);
  const level = useLevel();
  /** Size of the picture on the page. */
  const [area, setArea] = useState(0);
  /** Nothing is drawn before all is ready, the first picture would have to wait for each shader. */
  const [warm, setWarm] = useState(false);
  const warmed = useCallback(() => {
    renderer().domElement.style.display = "block";
    setWarm(true);
  }, []);
  const stage = useMemo(() => ({ warm, warmed }), [warm, warmed]);
  const [error, setError] = useState<{ it: unknown } | null>(null);
  const torn = useCallback((it: unknown) => setError({ it }), []);
  const box = useRef<HTMLDivElement>(null);
  const root = useRef<ReconcilerRoot<HTMLCanvasElement> | null>(null);
  const size = useSize(box);
  useLayoutEffect(
    () => () => {
      cover(true);
      root.current?.unmount();
      root.current = null;
    },
    [],
  );
  useLayoutEffect(() => {
    if (!size) return;
    const gl = renderer();
    if (!root.current) {
      // Its key is a canvas that nobody ever sees: the old scene may still be about to leave the real one.
      root.current = createRoot(document.createElement("canvas"));
      // Until all is ready it is not even a part of the page. The browser would have to wait for every picture that nobody is meant to see.
      gl.domElement.style.display = "none";
      box.current!.appendChild(gl.domElement);
    }
    const { sharp, least } = sizeOf(level, area, window.devicePixelRatio);
    pace.stage(area * sharp * sharp, sharp, least);
    void root.current.configure({
      gl, size, flat: true,
      shadows: { type: THREE.PCFShadowMap },
      dpr: sharp * pace.scale,
      // `Run` tells when it is time for a picture.
      frameloop: "never",
      camera: { near: 0.4, far: 11000, fov: 50 },
      onCreated: ({ scene }) => {
        // React Three Fiber has just set the renderer to none at all.
        load(gl);
        scene.background = new THREE.Color(C.sky);
        // There from the start, or every material would have to be compiled again when the fog comes.
        scene.fog = new THREE.Fog(C.sky, 1, 1e7);
      },
    });
    root.current.render(
      <Net onError={torn}>
        <Warm value={stage}>{children}</Warm>
        <Pacer measure={measure} paused={paused} />
        <Repaint paused={paused && warm} onArea={setArea} />
        <Run paused={paused || !warm} sharp={sharp} watched={watched} curtain={measure} />
      </Net>,
    );
  });
  if (error) throw error.it;
  return <div ref={box} style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }} />;
}
