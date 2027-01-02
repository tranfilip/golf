"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { clubById, isPutter, puttSwing } from "@/game/clubs";
import { clamp, lerp, long, smoothstep, type Vec2 } from "@/game/geom";
import { live, nowSeconds, powerNow } from "@/game/live";
import { CUP_RADIUS, STEP, type BallEvent } from "@/game/physics";
import { footingAt } from "@/game/footing";
import { isFeat, scoreKey } from "@/game/rules";
import { sound } from "@/game/sound";
import { INTRO_SECONDS, isAiming, TAP_SECONDS, useGame, type Phase } from "@/game/store";
import { LOCK_HOLD } from "@/game/strokeconfig";
import type { Terrain } from "@/game/terrain";
import { DRAW, DRAW_CAPPED, playTrip, stance, STOW, STOW_CAPPED, TOSSED, UNVEIL, type Shot, type Trip } from "@/game/trip";
import type { HoleWorld } from "@/game/world";
import { WEBKIT } from "@/lib/engine";
import { readInsets, type Insets } from "@/lib/insets";
import { useSettings } from "@/lib/settings";
import { burst } from "./Effects";
import { closeOver, pushDown } from "./CloudSea";
import { smokeAt } from "./Steam";
import { findRoom, slide, type Room } from "./frame";
import { gait, strikeDelay, WAGGLE } from "./golfer/pose";
import { ballSize, onTee, teeHeight } from "./lie";
import { aimPose, BESIDE, between, copyPose, cupPose, facePose, followPose, fovFor, Glide, introPose, isTall, newPose, overviewPose, setPose, SHARE, shareFor, TOGETHER, tripPose, turned, turnTowards, type Pose } from "./pose";
import { ripple, rippleAt } from "./Ripple";
import { eyeOf, Sight } from "./sight";
import { sky } from "./skylight";
import { strikeGround } from "./Strike";
import { TRACE_SECONDS } from "./trace";

/** Balls in games fly a little faster than real ones. */
const PACE = 1.25;
/** The cup is worth a closer look, so time slows down around it. */
const SLOW = 0.42;
/** Seconds before the ball reaches the cup when the camera starts to move in. */
const CLOSE_UP = 0.95;

/**
 * Seconds after the ball has come to rest in the cup until everybody turns to the golfer, and a little before that. The
 * camera cuts to him then, and the page brings up the result. So all that can be known earlier is done earlier.
 */
const FALLEN = { ready: 1.1, over: 1.25 };

/** Metres before the ball where the camera begins to move in on the golfer and where it is as close to him as for aiming. */
const MOVE_UP = [16, 6] as const;

/** Seconds the camera takes to the next stroke when nobody is seen on his way there. */
const HOP = 0.45;

/** So far into climbing aboard, from 0 to 1, the golfer lets himself down on the seat. */
const SEATED = 0.76;
/** And so far into it his first foot stands on the floor of the cart, or his last one leaves it. */
const ABOARD = 0.4;
/** Shares of the time at the bag, or seconds after the club was picked at the ball, when its sounds begin. */
const AT_BAG = { draw: 0.12, stow: 0.36, drawCapped: 0.09, coverOff: 0.36, coverOn: 0.45, stowCapped: 0.68, unveil: 0.2 } as const;
/** Snow lies from this share of the weather on. */
const SNOWY = 0.25;
/** Metres above the clouds from which the camera stays behind a ball that falls into them. No island lies that low. */
const DEEP = 26;

/** Everything the loop needs from one picture to the next. Made once, so that nobody has to clean up after it during a shot. */
const memory = () => ({
  owed: 0, seen: 0, part: -1, landed: 0, party: 0, cupYaw: 0, close: false, /** Height that the camera takes for the ground below a flying ball. */ floor: 0, act: "", room: null as Room | null, looked: 0, /** The stroke whose sound has begun, whether it was something special, and whether the panel with its result has been looked at already. */ cheered: -1, feat: false, roomy: false, slideX: 0, slideY: 0,
  /** When the camera set off from `hop` to the next stroke, how far from that pose it stood and how much less far ahead it looked, see `Sight`. */
  hopAt: -Infinity, hopOff: { x: 0, y: 0, z: 0 }, hopBack: 0, back: 0,
  swung: 0, foot: 0, board: 0, did: "", since: 0, waggled: 0, time: 0, bx: 0, by: 0, bz: 0, gx: NaN, gy: NaN, vx: 0, vy: 0, stayed: false,
  /** Where the camera would like to be, when the player aims, when everybody stays put, on foot and on the way. */
  want: newPose(), hop: newPose(), aim: newPose(), stay: newPose(), foothold: newPose(), other: newPose(),
  /** Place the ball was struck from. */
  from: [0, 0] as Vec2,
  move: [0, 0] as Vec2, pivot: [0, 0] as Vec2, spot: [0, 0] as Vec2,
  feet: { x: 0, y: 0, z: 0 },
  /** What `onFoot` and `onTheWay` have to know about this picture. */
  now: { x: 0, y: 0, z: 0, reach: 0, putting: false, aspect: 1, trip: null as Trip | null },
});
type Memory = ReturnType<typeof memory>;

/** Runs the ball, the golfer and the camera, once per frame and in that order. */
export function Director({ world, terrain }: { world: HoleWorld; terrain: Terrain }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const glide = useRef(new Glide());
  const run = useRef<Memory>(null);
  const sight = useMemo(() => new Sight(world), [world]);
  const target = useRef(new THREE.Vector3());
  const insets = useRef<Insets>({ top: 0, left: 0, right: 0 });

  useEffect(() => {
    glide.current.at = null;
    if (run.current) run.current.hopAt = -Infinity;
  }, [world]);

  useEffect(() => {
    sound.outdoors(true);
    return () => {
      sound.outdoors(false);
      sound.roll(null);
    };
  }, []);

  useEffect(() => {
    camera.fov = fovFor(size.width / size.height);
    camera.updateProjectionMatrix();
    insets.current = readInsets();
  }, [camera, size]);

  useFrame(() => {
    // Behind the curtain it shows the whole hole to the graphics chip. Nobody moves meanwhile, and the camera knows nothing of it afterwards.
    if (live.tour) return visit(camera, size, live.tour);
    const game = useGame.getState();
    game.renew();
    const now = nowSeconds();
    const aspect = size.width / size.height;
    const r = (run.current ??= memory());
    const dt = clamp(now - r.time, 0, 0.1);
    r.time = now;
    const px = world.hole.pin[0];
    const py = world.hole.pin[1];
    const { golfer, cart } = live;

    // --- ball ---------------------------------------------------------------
    if (game.phase === "swing" && r.swung !== live.swungAt) {
      r.swung = live.swungAt;
      sound.swing(golfer.club, golfer.back, strikeDelay(golfer.club, golfer.back));
    }
    if (game.phase === "swing") game.ponder();
    if (game.phase === "swing" && now - live.swungAt >= strikeDelay(golfer.club, golfer.back)) {
      game.impact();
      r.owed = r.seen = r.landed = r.bz = 0;
      r.close = false;
      r.floor = live.ball.ground;
      r.from[0] = live.ball.x;
      r.from[1] = live.ball.y;
      const { x, y } = live.ball;
      // The contact lies somewhere between the last picture and this one, everything that flies up knows when exactly.
      if (live.sim && !live.sim.rolling)
        strikeGround({ x, y, yaw: live.heading, lie: game.lie, club: golfer.club, power: golfer.back, teed: onTee(world, x, y), at: live.swungAt + strikeDelay(golfer.club, golfer.back) });
    }
    /** Seconds after the ball has stopped until its ribbon is gone. Nobody turns away before that. */
    const shown = r.landed && useSettings.getState().tracer ? r.landed + TRACE_SECONDS - live.since : 0;
    const { sim, fate } = live;
    const phase = useGame.getState().phase;
    const inPhase = Math.max(0, now - live.since);
    /** Simulated seconds until the ball reaches the cup, negative once it is there. */
    const toCup = sim && fate?.cupAt != null ? fate.cupAt - sim.time : Infinity;
    // A tap-in is only a formality, no slow motion and no close-up for it.
    const atCup = !game.auto && toCup < CLOSE_UP && (sim!.captured || toCup > -0.75);
    if (phase !== "flight") sound.roll(null);
    if (sim && phase === "flight") {
      r.owed += dt * PACE * (atCup ? 1 - (1 - SLOW) * smoothstep((0.42 - toCup) / 0.3) : 1);
      while (r.owed >= STEP && !sim.done) {
        r.bx = sim.x;
        r.by = sim.y;
        r.bz = sim.z;
        sim.step();
        r.owed -= STEP;
      }
      // The picture falls between two steps of the simulation.
      const k = sim.done || !r.bz ? 1 : r.owed / STEP;
      const x = lerp(r.bx, sim.x, k);
      const y = lerp(r.by, sim.y, k);
      const z = lerp(r.bz, sim.z, k);
      const ground = terrain.topAt(x, y);
      const above = z - world.topAt(x, y);
      const inside = long(x - px, y - py) < CUP_RADIUS + 0.02;
      const { ball } = live;
      ball.x = x;
      ball.y = y;
      // Between islands in the air it may fall past a bridge or along the side of an island.
      ball.z = world.airy && above < 0 && !inside ? z : ground + (inside ? above : Math.max(0, above));
      ball.ground = ground;
      // There the camera stays as high as the last solid ground, until the ball has fallen below that.
      r.floor = !world.airy ? ground : Math.max(world.clouds + 8, world.beyond(x, y) ? Math.min(r.floor, ball.z) : ground);
      for (; r.seen < sim.events.length; r.seen++) react(sim.events[r.seen], now, world);
      const rolls = sim.rolling && !sim.done && !sim.captured && !inside;
      sound.roll(rolls ? footingAt(world, sim.x, sim.y, sky.snow > SNOWY) : null, sim.speed);
      if (sim.landed && !r.landed) r.landed = now;
      if (sim.done) game.shotEnded();
    } else if (phase === "pause" && inPhase > (game.outcome === "rest" ? Math.max(0.5, shown) : game.outcome === "holed" ? FALLEN.over : 1.6)) {
      if (game.outcome === "holed" && r.cheered !== live.since) cheer(r, 0);
      game.resume();
    } else if (phase === "pause" && game.outcome === "holed" && inPhase > FALLEN.ready) {
      // One thing in each picture.
      if (r.cheered !== live.since) cheer(r, FALLEN.over - inPhase);
      else if (!r.roomy) {
        lookForRoom(r, now, ".result", r.feat, size, insets.current);
        r.roomy = true;
      }
    } else if (phase === "locked" && inPhase >= LOCK_HOLD) game.startPower();
    else if (phase === "tap" && inPhase >= TAP_SECONDS) game.tapIn();

    // --- golfer -------------------------------------------------------------
    const act = useGame.getState().phase;
    const { trip } = live;
    let shot: Shot | null = null;
    let cut = false;
    const { ball } = live;
    const putting = isPutter(clubById(game.club));
    if (isAiming(act) || act === "tap") {
      r.spot[0] = ball.x;
      r.spot[1] = ball.y;
      stance(r.spot, live.yaw, game.club, golfer);
      golfer.act = "address";
      golfer.club = game.club;
      golfer.t = Math.max(0, now - live.since);
      golfer.back = act === "power" ? (putting ? puttSwing(powerNow(), live.load) : powerNow()) : act === "tap" ? 0.12 * smoothstep((now - live.since - TAP_SECONDS + 0.3) / 0.3) : 0;
      golfer.tee = onTee(world, ball.x, ball.y) ? teeHeight(game.club) * ballSize(ball.x, ball.y, ball.z) : 0;
      // A club picked at the ball still has its headcover on.
      const off = live.unveilAt === null ? Infinity : now - live.unveilAt;
      golfer.capped = off < TOSSED;
      if (off >= 0 && off < UNVEIL) {
        golfer.act = "unveil";
        golfer.t = off;
      }
    } else if (act === "swing" || act === "flight" || (act === "pause" && golfer.act === "swing")) {
      const t = Math.max(0, now - live.swungAt);
      const hold = strikeDelay(golfer.club, golfer.back) + (isPutter(clubById(golfer.club)) ? 0.9 : 1.25);
      if (golfer.act === "swing" && t > hold) {
        golfer.act = "watch";
        golfer.t = 0;
      } else golfer.t = golfer.act === "swing" ? t : golfer.t + dt;
    } else if (trip && (act === "travel" || act === "leave" || act === "intro")) {
      const t = Math.max(0, now - live.tripAt);
      const index = playTrip(trip, t, golfer, cart);
      const part = trip.parts[index];
      shot = part.shot;
      cut = !!part.cut && index !== r.part && act !== "intro";
      r.part = index;
      if (t >= trip.total) game.arrive();
    } else golfer.t += dt;
    if (act !== "travel" && act !== "leave" && act !== "intro") r.part = -1;
    // One foot comes down in the middle of a stride, the other one at its end.
    const foot = golfer.act === "walk" ? Math.floor((2 * golfer.t) / gait(golfer.speed).stride) : 0;
    if (foot !== r.foot && golfer.act === "walk" && act !== "intro") sound.step(golfer.speed, under(world, golfer.x, golfer.y), inPuddle(world, golfer.x, golfer.y));
    r.foot = foot;
    const aboard = (golfer.act === "ride" || golfer.act === "climb") && act !== "intro";
    const board = golfer.board ?? 0;
    if (aboard && golfer.act === "climb") {
      if (passes(r.board, board, SEATED)) (board > r.board ? sound.sit : sound.rise)();
      if (passes(r.board, board, ABOARD)) sound.board();
    }
    r.board = board;
    // --- club, bag and headcover, each at its moment
    if (act !== "intro") {
      const { act: does, t } = golfer;
      const since = r.did === does ? r.since : 0;
      if (does === "draw") {
        const { drawCapped, coverOff, draw } = AT_BAG;
        if (begins(since, t, (golfer.capped ? drawCapped : draw) * (golfer.capped ? DRAW_CAPPED : DRAW))) sound.bag(true);
        if (golfer.capped && begins(since, t, coverOff * DRAW_CAPPED)) sound.cover(true);
      } else if (does === "stow") {
        const { stowCapped, coverOn, stow } = AT_BAG;
        if (golfer.capped && begins(since, t, coverOn * STOW_CAPPED)) sound.cover(false);
        if (begins(since, t, (golfer.capped ? stowCapped : stow) * (golfer.capped ? STOW_CAPPED : STOW))) sound.bag(false);
      } else if (does === "unveil" && begins(since, t, AT_BAG.unveil)) sound.cover(true);
      r.did = does;
      r.since = t;
    }
    // He tries out the club over the ball before the stroke, only now and then and never on the green.
    const round = Math.floor((now - WAGGLE.from) / WAGGLE.every);
    if (round !== r.waggled) {
      r.waggled = round;
      if (act === "aim" && golfer.act === "address" && !golfer.back && !putting && Math.random() < 0.6) sound.waggle(golfer.club);
    }
    if (aboard) sound.cart(cart.speed, under(world, cart.x, cart.y), true);
    else sound.cart(0);

    // --- camera -------------------------------------------------------------
    const toPin = long(px - ball.x, py - ball.y);
    // The target of a putt stays in the picture even when it lies behind the hole.
    const reach = putting ? (isAiming(act) || act === "swing" ? Math.max(toPin, live.aim) : toPin) : live.guide ? Math.max(live.guide.carry, Math.min(toPin, live.guide.carry * 1.15)) : game.range;
    const aim = aimPose(r.aim, ball, live.heading, reach, size, live.lift, putting);
    const gx = golfer.x;
    const gy = golfer.y;
    const gz = terrain.floorAt(gx, gy) + (golfer.up ?? 0);
    const here = r.now;
    here.x = gx;
    here.y = gy;
    here.z = gz;
    here.reach = reach;
    here.putting = putting;
    here.aspect = aspect;
    here.trip = trip;

    const cam = glide.current;
    /** One of the poses at hand, or something new written into this one. */
    const want = copyPose(r.want, aim);
    if (act === "tap" || act === "swing") {
      copyPose(r.stay, aim);
      r.stayed = true;
    } else if (act === "aim") r.stayed = false;
    let stiff = 3.4;
    let swivel = 0;
    let pivot: Vec2 | null = null;
    r.move[0] = r.move[1] = 0;
    if (act === "intro" && !(inPhase > INTRO_SECONDS && shot)) {
      introPose(want, world, clamp(inPhase / INTRO_SECONDS, 0, 1), aspect, aim);
      // Comes down right to the cart that is just pulling in.
      if (shot) between(want, want, onTheWay(r, r.other, shot, size), smoothstep((inPhase - INTRO_SECONDS + 1.3) / 1.3));
      stiff = 7;
    } else if (shot && act !== "aim") {
      onTheWay(r, want, shot, size);
      // Speed of whoever is being followed. A cut in the film or a step to somebody else is no speed.
      const riding = golfer.act === "ride";
      const fx = riding ? cart.x : gx;
      const fy = riding ? cart.y : gy;
      const way = long(fx - r.gx, fy - r.gy);
      if (cut || way > 2) {
        const towards = riding ? cart.yaw : golfer.face;
        const v = riding ? cart.speed : golfer.act === "walk" ? golfer.speed : 0;
        r.vx = Math.cos(towards) * v;
        r.vy = Math.sin(towards) * v;
      } else if (dt > 0 && way < dt * 16) {
        r.vx = (fx - r.gx) / dt;
        r.vy = (fy - r.gy) / dt;
      }
      r.gx = fx;
      r.gy = fy;
      r.move[0] = r.vx;
      r.move[1] = r.vy;
      stiff = riding ? 4.6 : 3;
      swivel = riding ? 2 : 1.7;
      if (shot === "ball") pivot = put(r.pivot, gx, gy);
    } else if (game.overview && act === "aim") {
      copyPose(want, above(world, aspect));
    } else if (act === "flight" || act === "pause") {
      const s = live.sim ?? sim;
      const v = s ? long(s.vx, s.vy) : 0;
      const done = act === "pause" && game.outcome === "holed" && !game.auto;
      if (game.auto && r.stayed) copyPose(want, r.stay);
      else if (atCup || done) {
        // Slide in beside the line of the ball, from the side the camera is already on.
        if (!r.close) {
          const from = cam.at?.yaw ?? live.heading;
          r.cupYaw = turnTowards(from, live.heading, 0.5) + 0.5;
          r.close = true;
        }
        const down = done || sim?.captured ? 1 : 0;
        cupPose(want, world, golfer, r.cupYaw, aspect, down);
        stiff = down ? 8 : 6;
      } else if (putting && act === "flight" && r.stayed && long(px - r.from[0], py - r.from[1]) < TOGETHER) {
        // Golfer and hole are both in the picture already, there is nothing to go after.
        copyPose(want, r.stay);
      } else if (putting && act === "pause" && game.outcome === "rest") {
        // Back to the golfer before he sets off, otherwise the camera would start right above his head.
        onFoot(r, want, cam.at?.yaw ?? live.heading, long(ball.x - gx, ball.y - gy), size);
      } else if (putting) {
        // Stay put and pan gently, so that the line of the putt remains readable.
        aimPose(want, ball, live.heading, Math.max(2.5, toPin), size, 0, true).yaw = cam.at?.yaw ?? live.heading;
        stiff = 2;
      } else {
        const high = Math.max(0, ball.z - r.floor);
        // Who watches a ball fall into the clouds stands back and looks down, or there would be nothing but white.
        const lost = world.airy ? clamp(1 - (ball.z - world.clouds) / DEEP, 0, 1) : 0;
        setPose(
          want, ball.x + Math.cos(live.heading) * v * 0.14, ball.y + Math.sin(live.heading) * v * 0.14, r.floor + high * 0.75,
          live.heading, ((aspect < 1 ? 31 : 27) + 9 * lost) * (Math.PI / 180), clamp(12 + v * 0.8 + high * 0.7 + 42 * lost, 12, 70),
        );
        // First a moment with the golfer, then after the ball.
        const go = smoothstep((now - live.swungAt - 0.55) / 1.1);
        stiff = lerp(0.5, 4.6, go);
        if (s) {
          r.move[0] = s.vx * PACE * go;
          r.move[1] = s.vy * PACE * go;
        }
      }
      if (act === "pause" && !done) stiff = putting ? 4 : 2.6;
    } else if (act === "swing") {
      stiff = 2.4;
      pivot = put(r.pivot, ball.x, ball.y);
    } else if (act === "holed" || act === "done") {
      // Around the golfer, with his face in the picture. He stands where the panel with the result leaves room.
      const over = act === "done";
      const feat = golfer.act === "triumph";
      if (over) r.roomy = false;
      if (r.roomy ? inPhase > 0.5 && now - r.looked > 0.5 : r.act !== act || now - r.looked > 0.5 || inPhase < 0.15) lookForRoom(r, now, over ? ".round-inner" : ".result", feat, size, insets.current);
      const yaw = golfer.face + Math.PI + 0.55 + (over ? Math.sin(inPhase * 0.22) * 0.6 : Math.sin(inPhase * 0.35) * 0.25);
      // The panel needs a moment before its size is known.
      cut = !over && (r.act !== act || inPhase < 0.15);
      // Where a panel leaves only a little room he is smaller, but never a dwarf.
      facePose(want, gx, gy, gz, yaw, over ? 0.26 : 0.36, Math.max(0.12, r.room!.tall / size.height), aspect);
      if (over && now - r.party > 0.9 && golfer.mood > 0) {
        r.party = now;
        burst("party", gx + Math.random() * 3 - 1.5, gy + Math.random() * 3 - 1.5, gz + 2.6, 12);
      }
    } else if (act === "aim") {
      // Aiming must feel attached to the finger, the camera turns around the ball together with it. It arrives gently, but
      // from the first move of the finger on nobody has to wait for it.
      const held = Math.max(smoothstep((inPhase - 0.7) / 0.8), live.turnedAt === null ? 0 : smoothstep((now - live.turnedAt) / 0.15));
      stiff = lerp(3.4, 7, held);
      swivel = lerp(3.4, 24, held);
      pivot = put(r.pivot, ball.x, ball.y);
    } else pivot = put(r.pivot, ball.x, ball.y);
    const come = (act === "aim" || act === "tap") && (live.leap || r.act !== act);
    if (come && (live.leap || !isAiming(r.act as Phase)) && cam.at && useSettings.getState().skipMoves) {
      copyPose(r.hop, cam.at);
      r.hopAt = now;
      r.hopBack = r.back;
      const plain = eyeOf(r.hopOff, cam.at);
      plain.x = live.camera.x - plain.x;
      plain.y = live.camera.y - plain.y;
      plain.z = live.camera.z - plain.z;
    }
    const hop = (now - r.hopAt) / HOP;
    const hopping = Number.isFinite(hop) && (isAiming(act) || act === "tap") && !!cam.at;
    // The picture in which the time is up still belongs to it, so it ends exactly where the camera has to be.
    if (hop >= 1 || !hopping) r.hopAt = -Infinity;
    if (pivot && cam.at && !hopping) turned(want, pivot, cam.at.yaw);
    // Whoever skips a ride does not have to sit through the flight of the camera.
    if (!hopping && come && cam.at && long(cam.at.x - want.x, cam.at.y - want.y) > 3) cut = true;
    r.act = act;
    live.leap = false;

    const way = smoothstep(hop);
    const p = live.still ? cam.cut(live.still) : hopping ? cam.cut(between(r.other, r.hop, want, way)) : cut ? cam.cut(want, r.move) : cam.to(want, stiff, swivel || stiff, dt, r.move, pivot);
    const eye = live.still ? eyeOf(live.camera, live.still) : hopping ? sight.hop(live.camera, p, r.hopOff, want, way) : sight.stand(live.camera, p, dt, cut);
    const cx = eye.x;
    const cy = eye.y;
    const cz = eye.z;
    const onGolfer = shot !== null || act === "holed" || act === "done" || act === "tap" || act === "swing" || isAiming(act);
    live.focus.x = onGolfer ? gx : ball.x;
    live.focus.y = onGolfer ? gy : ball.y;
    live.focus.z = onGolfer ? gz + 0.9 : ball.z;
    camera.position.set(cx, cz, -cy);
    camera.up.set(0, 1, 0);
    const back = (r.back = live.still ? 0 : hopping ? lerp(r.hopBack, sight.back(want, live.focus.x, live.focus.y), way) : sight.back(p, live.focus.x, live.focus.y));
    camera.lookAt(target.current.set(p.x - Math.cos(p.yaw) * back, p.z, Math.sin(p.yaw) * back - p.y));
    const room = act === "holed" || act === "done" ? r.room : null;
    const g = cut ? 1 : 1 - Math.exp(-2.4 * dt);
    r.slideX += ((room ? room.x - size.width / 2 : 0) - r.slideX) * g;
    r.slideY += ((room ? room.y - size.height / 2 : -live.raise) - r.slideY) * g;
    slide(camera, size, size.width / 2 + r.slideX, size.height / 2 + r.slideY);
    camera.updateMatrixWorld();

    // --- labels -------------------------------------------------------------
    if (live.labels.wind) turnTo(live.labels.wind, p.yaw - world.wind.to);
    const base = world.height(px, py);
    const flagTop = base + 2.7 * Math.min(4.5, Math.max(1, Math.hypot(cx - px, cy - py, cz - base) / 48));
    const showPin = isAiming(act) && toPin > 1.2;
    label(live.labels.pin, showPin, px, py, flagTop, camera, size, insets.current);
    const l = live.landing;
    const showLanding = act === "aim" && !putting && !game.overview && !!l && long(l[0] - px, l[1] - py) > 12;
    if (l) label(live.labels.landing, showLanding, l[0], l[1], world.height(l[0], l[1]), camera, size, insets.current);
    else label(live.labels.landing, false, 0, 0, 0, camera, size, insets.current);
  }, -1);

  return null;
}

// Whatever the loop above needs in every picture stands down here: made anew each time, somebody would have to clean up after it.
type Size = { width: number; height: number };

/** @param soon seconds until the golfer begins to dance */
function cheer(r: Memory, soon: number): void {
  const { round, course } = useGame.getState();
  r.cheered = live.since;
  r.roomy = false;
  const n = round!.scores.length - 1;
  const [strokes, { par }] = [round!.scores[n], course!.holes[n]];
  r.feat = isFeat(scoreKey(strokes, par));
  if (r.feat) sound.triumph(soon);
  else sound.fanfare(strokes <= par, soon);
}

/** Asks the page where the panel with the result leaves room for the golfer. */
function lookForRoom(r: Memory, now: number, panel: string, feat: boolean, size: Size, insets: Insets): void {
  r.looked = now;
  r.room = findRoom(panel, size, lowered(insets) + (panel === ".result" ? (feat ? 150 : 70) : 8), shareFor(SHARE.hole, size.width / size.height));
}

function put(out: Vec2, x: number, y: number): Vec2 {
  out[0] = x;
  out[1] = y;
  return out;
}

const under = (world: HoleWorld, x: number, y: number) => footingAt(world, x, y, sky.snow > SNOWY);

/** Whether something that was at `was` in the last picture and is at `is` now has come past `at`, from either side. */
const passes = (was: number, is: number, at: number): boolean => (was < at && is >= at) || (was > at && is <= at);
/** Whether it is just the time for something that begins `at` so many seconds. */
const begins = (since: number, t: number, at: number): boolean => since < at && t >= at && t < at + 0.3;

/**
 * On a long way to the ball he is followed like the cart is, over the last metres the camera moves in. From then on, and
 * on short ways from the start, the picture is the one for aiming, only around the golfer instead of the ball. So neither
 * the angle nor the distance changes any more until he stands there. `left` are the metres he still has to go.
 */
function onFoot(r: Memory, out: Pose, yaw: number, left: number, size: Size): Pose {
  const { x, y, z, reach, putting, aspect } = r.now;
  r.feet.x = x;
  r.feet.y = y;
  r.feet.z = z;
  const near = aimPose(r.foothold, r.feet, yaw, reach, size, 0, putting);
  const far = followPose(out, x, y, z, yaw, aspect);
  between(near, near, far, smoothstep((left - MOVE_UP[1]) / (MOVE_UP[0] - MOVE_UP[1])));
  return between(out, near, r.aim, smoothstep(1 - left / (isTall(aspect) ? 3.2 : 5)));
}

function onTheWay(r: Memory, out: Pose, kind: Shot, size: Size): Pose {
  const { golfer, cart } = live;
  const { x, y, z, aspect } = r.now;
  // The one that was played in this picture, he may just have arrived.
  const trip = r.now.trip!;
  const face = golfer.act === "cheer" || golfer.act === "sad" || golfer.act === "watch";
  const end = trip.end.golfer;
  return kind === "ball" && !face && golfer.act !== "ride" ? onFoot(r, out, live.heading, long(end.x - x, end.y - y), size) : tripPose(out, golfer, cart, z, aspect, trip.cart ? cart.yaw + BESIDE : live.heading);
}

/** Puts the camera somewhere else for a single picture. */
function visit(camera: THREE.PerspectiveCamera, size: { width: number; height: number }, { from, to }: NonNullable<typeof live.tour>): void {
  Object.assign(live.camera, from);
  Object.assign(live.focus, to);
  camera.position.set(from.x, from.z, -from.y);
  camera.up.set(0, 1, 0);
  camera.lookAt(to.x, to.z, -to.y);
  slide(camera, size, size.width / 2, size.height / 2);
  camera.updateMatrixWorld();
}

let seen: { world: HoleWorld; aspect: number; pose: Pose } | null = null;
/** The view from above stays the same as long as the hole and the window do. */
function above(world: HoleWorld, aspect: number): Pose {
  if (seen?.world !== world || seen.aspect !== aspect) seen = { world, aspect, pose: overviewPose(world, aspect) };
  return seen.pose;
}

/** A ball that hits the pole this fast, in metres a second, makes it tremble as much as it ever does. */
const POLE_HARD = 10;
/** Only the pole passes a knock on to the flag. A soft tap right after a hard hit does not cut its tremble short. */
function knock(power: number, now: number): void {
  if (now - live.knock.at < 0.3 && power < live.knock.power) return;
  live.knock = { power, at: now };
}

/** Rings for the ball that is just dropping: one, two for a birdie, three for anything better. The stroke itself is not counted yet. */
function ringsNow(): number {
  const { round, course, kept } = useGame.getState();
  if (!round || !course || kept) return 1;
  const key = scoreKey(round.strokes + 1, course.holes[round.scores.length].par);
  return isFeat(key) ? 3 : key === "birdie" ? 2 : 1;
}

/** Whether water stands at a place right now. */
const inPuddle = (world: HoleWorld, x: number, y: number) => !!world.ground.puddles && world.puddleAt(x, y) > 0.5;

/** Sounds, chips, rings and the shiver of the flag that belong to an event of the simulation. */
function react(e: BallEvent, now: number, world: HoleWorld): void {
  const { x, y, z } = live.ball;
  switch (e.type) {
    case "bounce":
      if (e.speed > 1.2) sound.land(footingAt(world, ...e.at, sky.snow > SNOWY), e.speed, inPuddle(world, ...e.at));
      return;
    case "puddle":
      if (e.speed < 0.3) return;
      sound.puddle(e.speed);
      if (e.speed > 1) burst("splash", ...e.at, z, Math.round(clamp(2 + e.speed * 0.5, 2, 10)));
      return rippleAt(...e.at, e.speed > 4 ? 3 : 2, clamp(0.6 + e.speed * 0.06, 0.6, 1.5));
    case "tree":
      sound.tree(e.speed, e.trunk);
      return burst("leaf", x, y, z, 10);
    case "rock":
      if (e.speed < 0.8) return;
      sound.rock(e.speed);
      return burst("rock", x, y, z, e.speed > 8 ? 9 : 4);
    case "spring":
      pushDown(e.cloud);
      return sound.spring(e.speed);
    case "splash":
      // Lava does not splash, the ball is gone in a cloud of smoke.
      if (world.airy && world.beyond(x, y)) {
        sound.cloud();
        return closeOver(x, y, z);
      }
      if (world.lavaAt(x, y)) {
        sound.lava();
        return smokeAt(x, y, z);
      }
      sound.splash();
      return burst("water", x, y, z, 14);
    case "pole":
      sound.pole(e.speed, e.foot);
      return knock(Math.min(1, e.speed / POLE_HARD), now);
    case "lip":
      return sound.rim(e.speed);
    case "rattle":
      return sound.rattle(e.speed);
    case "bottom":
      sound.bottom(e.speed);
      // The ball may hop in the cup, only its first knock counts. "holed" would be too late, it waits until the ball lies still.
      if (live.sim!.events.find(({ type }) => type === "bottom") === e) ripple(ringsNow());
  }
}

/** The cards at the top are 12 px from the edge, or as low as a phone with a camera in its screen wants them, see --top in globals.css. */
const lowered = ({ top }: Insets) => Math.max(0, top - 12);

/** What each element has been told last. Most of the time nothing has changed since, and then the page has nothing to do and nobody has to write a new line for it. */
const told = new WeakMap<Element, { a: number; b: number }>();
function news(el: Element, a: number, b: number): boolean {
  const was = told.get(el);
  if (was && was.a === a && was.b === b) return false;
  if (was) {
    was.a = a;
    was.b = b;
  } else told.set(el, { a, b });
  return true;
}
/** In Safari whole degrees will do for so small an arrow, elsewhere it costs nothing to be more exact. */
const TURNS = WEBKIT ? { per: 180 / Math.PI, unit: "deg" } : { per: 1000, unit: "e-3rad" };
function turnTo(el: HTMLElement | SVGElement, yaw: number): void {
  const n = Math.round(yaw * TURNS.per);
  if (news(el, n, 0)) el.style.transform = `rotate(${n}${TURNS.unit})`;
}

const v = new THREE.Vector3();
function label(
  el: HTMLElement | null, show: boolean, x: number, y: number, z: number,
  camera: THREE.Camera, size: { width: number; height: number }, insets: Insets,
) {
  if (!el) return;
  v.set(x, z, -y).project(camera);
  const ok = show && v.z < 1 && Math.abs(v.x) < 1 && v.y > -1 && v.y < 2.5;
  // It goes on being there, see `.off` in globals.css.
  const seen = ok ? "1" : "0";
  if (el.style.opacity !== seen) el.style.opacity = seen;
  if (!ok) return;
  const sx = clamp(((v.x + 1) / 2) * size.width, insets.left + 40, size.width - insets.right - 40);
  // Next to the cards at the top there is no room, below them there is. On the right wind and weather hang there too.
  // A pole taller than the picture keeps its label.
  const sy = Math.max(((1 - v.y) / 2) * size.height, lowered(insets) + (sx > size.width - insets.right - 200 ? 150 : sx < insets.left + 230 || sx > size.width - insets.right - 230 ? 112 : 44));
  // In Safari on whole pixels of the screen: a layer of its own is only as sharp as the place it lies on, see globals.css.
  const dots = WEBKIT ? window.devicePixelRatio || 1 : 10;
  const px = Math.round(sx * dots);
  const py = Math.round(sy * dots);
  if (news(el, px, py)) el.style.transform = `translate(${px / dots}px, ${py / dots}px)`;
}
