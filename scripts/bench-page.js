/**
 * Runs in the page before anything else of it, see bench.mjs. Counts everything that goes to the graphics chip, what each
 * picture costs the processor, and what is left lying around in memory.
 * @param dry nothing is really painted. What is left is the work of the game itself, which no software renderer hides.
 */
export function watchPage({ dry, saved, seed }) {
  for (const [key, value] of Object.entries(saved)) localStorage.setItem(`golfingers.${key}`, JSON.stringify(value));
  // The same drops, gusts and birds every time.
  let a = seed;
  Math.random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const now = { calls: 0, faces: 0, corners: 0, sent: 0, lists: 0, renewed: 0, made: 0, audio: 0, waits: 0, painted: 0, split: 0, cold: 0 };
  const memory = { textures: 0, buffers: 0, targets: 0 };
  const programs = { count: 0, late: 0 };
  const pictures = [];
  const tasks = [];
  const bench = (window.bench = { now, memory, programs, pictures, tasks, dry, view: null });

  // --- graphics chip --------------------------------------------------------
  const gl = WebGL2RenderingContext.prototype;
  const { getParameter } = gl;
  /**
   * Things that have been drawn since the picture was begun. Whoever sends something to the chip after that tears the
   * picture in two: an iPhone has to put away all four samples of what is there and fetch them again.
   */
  let begun = 0;
  const cuts = (bench.cuts = new Map());
  const cut = () => {
    if (!begun) return;
    now.split++;
    begun = 0;
    const { thing } = bench.ways;
    const name = thing ? `${thing.object.name || thing.object.type}/${thing.material.name || thing.material.type}` : "?";
    cuts.set(name, (cuts.get(name) ?? 0) + 1);
  };
  const wrap = (name, make) => {
    const own = gl[name];
    gl[name] = make(own);
  };
  const faces = (mode, count) => (mode === 4 ? count / 3 : mode === 5 || mode === 6 ? count - 2 : 0);
  const draws = (countAt, copiesAt) => (own) =>
    function (...args) {
      const copies = copiesAt === undefined ? 1 : args[copiesAt];
      // Nothing of it or without an end: both are only ever asked for by mistake, and neither is drawn.
      if (!args[countAt] || !copies || !Number.isFinite(args[countAt] * copies)) return own.apply(this, args);
      goes(this, args[0]);
      begun++;
      now.calls++;
      now.faces += faces(args[0], args[countAt]) * copies;
      now.corners += args[countAt] * copies;
      if (!bench.dry) own.apply(this, args);
    };
  wrap("drawArrays", draws(2));
  wrap("drawElements", draws(1));
  wrap("drawArraysInstanced", draws(2, 3));
  wrap("drawElementsInstanced", draws(1, 4));
  wrap("linkProgram", (own) => function (p) {
    programs.count++;
    // Neither behind the loading screen nor behind the curtain, whatever it is that has asked for it.
    if (window.golfingers?.isCovered?.() === false) programs.late++;
    own.call(this, p);
  });

  /**
   * What a chip like that of an iPhone has to get ready when something is drawn in a way that is new to it: the shader
   * together with the layout of its corners, the blending and the kind of picture it paints on. It does so in the very
   * moment of the first drawing, and everything waits. So the ways of drawing are kept, and whatever is new after the
   * scene has been shown is told by its name.
   */
  const ways = (bench.ways = { known: new Map(), late: [], thing: null, chip: null });
  const ids = new WeakMap();
  let lastId = 0;
  const idOf = (thing) => (thing ? (ids.get(thing) ?? (ids.set(thing, ++lastId), lastId)) : 0);
  const chipNow = { program: null, frame: null, array: null, on: new Set(), blend: "", mask: "true,true,true,true", depth: true };
  /** Layout of the corners for each list of them, forgotten as soon as something about it changes. */
  const layouts = new Map();
  const changed = () => layouts.delete(idOf(chipNow.array));
  const after = (name, note) => wrap(name, (own) => function (...args) {
    const out = own.apply(this, args);
    note(...args);
    return out;
  });
  after("useProgram", (p) => (chipNow.program = p));
  after("bindFramebuffer", (target, f) => {
    if (target === 36008) return;
    if (chipNow.frame !== f) begun = 0;
    chipNow.frame = f;
  });
  after("clear", () => (begun = 0));
  after("bindVertexArray", (a) => (chipNow.array = a));
  after("bindBuffer", (target) => target === 34963 && changed());
  for (const name of ["vertexAttribPointer", "vertexAttribIPointer", "enableVertexAttribArray", "disableVertexAttribArray", "vertexAttribDivisor"]) after(name, changed);
  after("enable", (what) => chipNow.on.add(what));
  after("disable", (what) => chipNow.on.delete(what));
  for (const name of ["blendFunc", "blendFuncSeparate", "blendEquation", "blendEquationSeparate"]) after(name, (...args) => (chipNow.blend = name.includes("Equation") ? `${args} ${chipNow.blend.split(" ")[1] ?? ""}` : `${chipNow.blend.split(" ")[0] ?? ""} ${args}`));
  after("colorMask", (...args) => (chipNow.mask = String(args)));
  after("depthMask", (on) => (chipNow.depth = on));
  const [BLEND, COVERAGE] = [3042, 32926];
  /** Whether the scene has been shown. */
  const playing = () => !!window.golfingers?.game?.getState().drawn;
  /** The renderer tells what it is about to draw. */
  const named = () => {
    const chip = window.golfingers?.chip?.();
    if (!chip || chip === ways.chip) return;
    ways.chip = chip;
    const { renderBufferDirect } = chip;
    chip.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
      ways.thing = { object, material };
      renderBufferDirect(camera, scene, geometry, material, object, group);
      ways.thing = null;
    };
  };
  /**
   * An iPhone lets go of whatever no drawing has read for about a second, and the next one that needs it waits until it is
   * back. So for every list of corners it is noted in which picture it was read last, and which ones come back later than that.
   */
  const FORGETS = 60;
  const read = new WeakMap();
  const colds = (bench.colds = new Map());
  const reads = (list) => {
    const at = pictures.length;
    if (playing() && at - (read.get(list) ?? -Infinity) > FORGETS) {
      now.cold++;
      const { thing } = ways;
      const name = thing ? thing.object.name || thing.object.parent?.name || thing.object.type : "?";
      colds.set(name, (colds.get(name) ?? 0) + 1);
    }
    read.set(list, at);
  };
  /** Called with every drawing. */
  const goes = (c, mode) => {
    named();
    const array = idOf(chipNow.array);
    if (!layouts.has(array)) {
      const all = [];
      const lists = new Set([getParameter.call(c, 34965)]);
      for (let i = 0; i < 16; i++)
        if (c.getVertexAttrib(i, 34338)) {
          all.push([i, ...[34339, 34340, 34341, 34922, 35070].map((what) => c.getVertexAttrib(i, what)), c.getVertexAttribOffset(i, 34373)].join(":"));
          lists.add(c.getVertexAttrib(i, 34975));
        }
      lists.delete(null);
      layouts.set(array, { key: all.join(" "), lists: [...lists] });
    }
    const { key, lists } = layouts.get(array);
    lists.forEach(reads);
    const way = [idOf(chipNow.program), key, chipNow.on.has(BLEND) ? chipNow.blend : "-", chipNow.mask, chipNow.depth, chipNow.on.has(COVERAGE), chipNow.frame ? "map" : "picture", mode].join("|");
    if (ways.known.has(way)) return;
    const { thing } = ways;
    const name = thing ? `${thing.object.name || thing.object.parent?.name || thing.object.type}/${thing.material.name || thing.material.type}` : "?";
    ways.known.set(way, name);
    if (playing()) ways.late.push({ name, way, phase: window.golfingers?.game?.getState().phase, t: performance.now() });
  };
  const sizes = new WeakMap();
  const holds = (kind, thing, bytes) => {
    if (!thing) return;
    memory[kind] += bytes - (sizes.get(thing) ?? 0);
    sizes.set(thing, bytes);
  };
  const bytesOf = (data) => (typeof data === "number" ? data : (data?.byteLength ?? 0));
  wrap("bufferData", (own) => function (target, data, ...rest) {
    holds("buffers", getParameter.call(this, target === 34963 ? 34965 : target === 34962 ? 34964 : 35368), bytesOf(data));
    now.sent += bytesOf(data);
    now.made++;
    own.call(this, target, data, ...rest);
  });
  wrap("bufferSubData", (own) => function (target, at, data, from, length) {
    now.sent += length ? length * data.BYTES_PER_ELEMENT : data.byteLength;
    // Safari takes new memory for all of a list that a picture on its way still reads, however little of it has changed.
    const whole = sizes.get(getParameter.call(this, target === 34963 ? 34965 : target === 34962 ? 34964 : 35368)) ?? 0;
    now.lists++;
    now.renewed += whole;
    length === undefined ? own.call(this, target, at, data) : own.call(this, target, at, data, from, length);
  });
  // Bytes for one point of the formats that the game uses.
  const POINT = { 0x8229: 1, 0x822b: 2, 0x8058: 4, 0x8c43: 4, 0x81a6: 4, 0x8cac: 4, 0x88f0: 4, 0x81a5: 2, 0x8cad: 8, 0x881a: 8, 0x8814: 16, 0x822d: 2, 0x822f: 4, 0x8051: 3 };
  const pointOf = (format) => POINT[format] ?? 4;
  wrap("texStorage2D", (own) => function (target, levels, format, w, h) {
    const cube = target === 34067;
    holds("textures", getParameter.call(this, cube ? 34068 : 32873), w * h * pointOf(format) * (levels > 1 ? 4 / 3 : 1) * (cube ? 6 : 1));
    own.call(this, target, levels, format, w, h);
  });
  wrap("texImage2D", (own) => function (...args) {
    cut();
    if (args.length === 9) holds("textures", getParameter.call(this, 32873), args[3] * args[4] * pointOf(args[2]));
    own.apply(this, args);
  });
  wrap("texSubImage2D", (own) => function (...args) {
    cut();
    now.sent += args[8]?.byteLength ?? 0;
    own.apply(this, args);
  });
  wrap("renderbufferStorage", (own) => function (target, format, w, h) {
    holds("targets", getParameter.call(this, 36007), w * h * pointOf(format));
    own.call(this, target, format, w, h);
  });
  wrap("renderbufferStorageMultisample", (own) => function (target, samples, format, w, h) {
    holds("targets", getParameter.call(this, 36007), w * h * pointOf(format) * samples);
    own.call(this, target, samples, format, w, h);
  });
  for (const [name, kind] of [["deleteTexture", "textures"], ["deleteBuffer", "buffers"], ["deleteRenderbuffer", "targets"]])
    wrap(name, (own) => function (thing) {
      if (thing) holds(kind, thing, 0);
      own.call(this, thing);
    });
  // Whoever asks one of these has to wait for the graphics chip, in Safari even for the ones that seem harmless: the page
  // and the drawing are two programs there.
  for (const name of ["readPixels", "getError", "finish", "fenceSync", "clientWaitSync", "getSyncParameter", "getBufferSubData", "getQueryParameter", "getParameter", "checkFramebufferStatus", "getProgramParameter", "getProgramInfoLog", "getShaderInfoLog", "getShaderParameter", "getUniformLocation", "getAttribLocation", "getActiveUniform", "getActiveAttrib"])
    wrap(name, (own) => function (...args) {
      now.waits++;
      return own.apply(this, args);
    });

  // --- page -------------------------------------------------------------------
  // React tells this whenever it has changed something, whether that can be seen or not.
  now.commits = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, renderers: new Map(), inject: () => 1, onCommitFiberRoot: () => void now.commits++, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {} };

  /**
   * How much of the page lies over the picture and is painted anew, in screens. A change takes the whole layer it is on with
   * it, and whatever has no small one of its own is on one as large as the screen. Only moving a layer costs nothing.
   */
  const layers = new WeakMap();
  const isLayer = (el) => /transform|opacity/.test(getComputedStyle(el).willChange);
  const layerOf = (el) => {
    if (!layers.has(el)) layers.set(el, el.classList.contains("play") ? el : isLayer(el) ? el : el.parentElement ? layerOf(el.parentElement) : el);
    return layers.get(el);
  };
  const look = new MutationObserver((list) => {
    const touched = new Set();
    for (const { target, type } of list) {
      const el = target instanceof Element ? target : target.parentElement;
      if (!el?.closest(".play") || el.classList.contains("play") || el.tagName === "CANVAS") continue;
      const layer = layerOf(el);
      if (type !== "attributes" || layer !== el) touched.add(layer);
    }
    for (const layer of touched) {
      const { width, height } = layer.getBoundingClientRect();
      now.painted += (width * height) / (innerWidth * innerHeight);
    }
  });

  /**
   * Parts of the page that get a picture of their own while the game is being played: something new that moves, or something
   * that has only now begun to. Safari has to get memory for each of them and to paint it, and the next picture waits.
   */
  const born = (bench.born = []);
  const nameOf = (el) => `${el.tagName.toLowerCase()}${[...el.classList].map((c) => `.${c}`).join("")}`;
  const apart = new WeakSet();
  const bear = (el, why) => {
    if (apart.has(el) || !el.closest?.(".play")) return;
    apart.add(el);
    if (playing()) born.push({ name: `${nameOf(el)} (${why})`, phase: window.golfingers.game.getState().phase, t: performance.now() });
  };
  const grown = new MutationObserver((list) => {
    for (const { addedNodes } of list)
      for (const node of addedNodes)
        if (node instanceof Element) for (const el of [node, ...node.querySelectorAll("*")]) if (isLayer(el) || /auto|scroll/.test(getComputedStyle(el).overflowX)) bear(el, "new");
  });
  for (const name of ["animationstart", "transitionrun"])
    document.addEventListener(name, (e) => (e.animationName || /transform|opacity|translate|scale|rotate/.test(e.propertyName)) && !isLayer(e.target) && bear(e.target, e.animationName ?? e.propertyName), true);
  document.addEventListener("DOMContentLoaded", () => grown.observe(document.body, { subtree: true, childList: true }));
  document.addEventListener("DOMContentLoaded", () => look.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["style"] }));

  // --- sound ----------------------------------------------------------------
  for (const name of Object.getOwnPropertyNames(BaseAudioContext.prototype)) {
    if (!/^create(?!Buffer$|PeriodicWave)/.test(name)) continue;
    const own = BaseAudioContext.prototype[name];
    BaseAudioContext.prototype[name] = function (...args) {
      now.audio++;
      return own.apply(this, args);
    };
  }
  now.automated = 0;
  const glide = AudioParam.prototype.setTargetAtTime;
  AudioParam.prototype.setTargetAtTime = function (...args) {
    now.automated++;
    return glide.apply(this, args);
  };

  // --- pictures ---------------------------------------------------------------
  const own = window.requestAnimationFrame.bind(window);
  const clock = performance.now.bind(performance);
  const line = Object.getOwnPropertyDescriptor(AnimationTimeline.prototype, "currentTime").get;
  /** Milliseconds that the clock of the page is ahead of the real one, and the time while it stands still in a rush. */
  let ahead = 0;
  let still = null;
  performance.now = () => still ?? clock() + ahead;
  Object.defineProperty(document.timeline, "currentTime", { get: () => still ?? (line.call(document.timeline) ?? 0) + ahead });
  let queue = new Map();
  let last = 0;
  let asked = false;
  /** One turn of the display with everything that waits for it. */
  const turn = (t) => {
    const works = queue;
    queue = new Map();
    // Whatever has been drawn until now is on the screen.
    begun = 0;
    const picture = { t, cpu: 0, calls: now.calls, faces: now.faces, corners: now.corners, sent: now.sent, lists: now.lists, renewed: now.renewed, made: now.made, audio: now.audio, automated: now.automated, commits: now.commits, waits: now.waits, painted: now.painted, split: now.split, cold: now.cold, works: [...works.values()].filter((work) => !work.ours).length, heap: performance.memory?.usedJSHeapSize ?? 0 };
    pictures.push(picture);
    const from = clock();
    for (const [id, work] of works) if (!gone.has(id)) work(t);
    gone.clear();
    picture.cpu = clock() - from;
  };
  /** Works of this very turn that somebody no longer wants. */
  const gone = new Set();
  const ask = () => {
    if (asked || still !== null) return;
    asked = true;
    own((t) => {
      asked = false;
      if (still === null && queue.size) turn(t + ahead);
    });
  };
  window.requestAnimationFrame = (work) => {
    queue.set(++last, work);
    ask();
    return last;
  };
  window.cancelAnimationFrame = (id) => {
    if (!queue.delete(id)) gone.add(id);
  };
  /**
   * Lets the page draw one picture right after the other instead of waiting for the display. Its clock goes on by a
   * sixtieth of a second each time, however long that really takes, so the same things happen on every machine.
   * @param until says when it is over, after `most` seconds on the clock of the page at the latest
   */
  bench.rush = async (most, until = () => false) => {
    const { port1, port2 } = new MessageChannel();
    let next = () => {};
    port1.onmessage = () => next();
    still = clock() + ahead;
    const end = still + most * 1000;
    while (still < end && !until()) {
      still += 1000 / 60;
      turn(still);
      // React and everybody else who has been waiting for the picture to be over.
      await new Promise((done) => {
        next = done;
        port2.postMessage(0);
      });
    }
    ahead = still - clock();
    still = null;
    port1.close();
    ask();
  };
  try {
    new PerformanceObserver((list) => list.getEntries().forEach((e) => tasks.push({ t: e.startTime, ms: e.duration }))).observe({ type: "longtask", buffered: true });
  } catch {
    // Not every browser tells.
  }

  /** Everything since `from`, a place in `pictures`. Turns of the display without a picture count for nothing. */
  bench.sum = (from, to = pictures.length - 1) => {
    const all = [];
    for (let i = from; i < to; i++) {
      const [p, q] = [pictures[i], pictures[i + 1]];
      const drawn = Object.fromEntries(["calls", "faces", "corners", "sent", "lists", "renewed", "made", "audio", "automated", "commits", "waits", "painted", "split", "cold"].map((k) => [k, q[k] - p[k]]));
      all.push({ ...drawn, works: p.works, cpu: p.cpu, gap: q.t - p.t, grown: q.heap - p.heap, t: p.t });
    }
    const painted = all.filter((p) => p.calls);
    if (!painted.length) return null;
    const by = (k) => painted.map((p) => p[k]).sort((x, y) => x - y);
    const at = (list, share) => list[Math.min(list.length - 1, Math.floor(list.length * share))];
    const mean = (list) => list.reduce((x, y) => x + y, 0) / Math.max(1, list.length);
    const cpu = by("cpu");
    // From one picture to the next one, whatever the display did in between.
    const gaps = [];
    for (let i = 1; i < painted.length; i++) gaps.push(painted[i].t - painted[i - 1].t);
    gaps.sort((x, y) => x - y);
    const slowest = gaps.slice(-Math.max(1, Math.round(gaps.length / 100)));
    const [t0, t1] = [pictures[from].t, pictures[to].t];
    return {
      pictures: painted.length, fps: 1000 / mean(gaps), low: 1000 / mean(slowest), gap95: at(gaps, 0.95), worst: gaps.at(-1),
      cpu: mean(cpu), cpuHalf: at(cpu, 0.5), cpu95: at(cpu, 0.95), cpuMost: cpu.at(-1),
      calls: at(by("calls"), 0.5), callsMost: by("calls").at(-1), faces: at(by("faces"), 0.5), facesMost: by("faces").at(-1), corners: at(by("corners"), 0.5),
      sent: mean(by("sent")), lists: mean(by("lists")), listsMost: by("lists").at(-1), renewed: mean(by("renewed")), made: all.reduce((n, p) => n + p.made, 0), cold: all.reduce((n, p) => n + p.cold, 0), works: Math.max(...all.map((p) => p.works)), audio: painted.reduce((n, p) => n + p.audio, 0), automated: mean(by("automated")), commits: painted.reduce((n, p) => n + p.commits, 0), waits: all.reduce((n, p) => n + p.waits, 0), split: all.reduce((n, p) => n + p.split, 0) / painted.length, painted: all.reduce((n, p) => n + p.painted, 0) / painted.length, gap: at(gaps, 0.5), even: mean(gaps),
      // Whatever the heap grows by between two collections is garbage sooner or later.
      garbage: all.reduce((n, p) => n + Math.max(0, p.grown), 0) / painted.length,
      collected: all.filter((p) => p.grown < -2e5).length,
      long: tasks.filter((k) => k.t >= t0 && k.t <= t1).length, longest: Math.max(0, ...tasks.filter((k) => k.t >= t0 && k.t <= t1).map((k) => k.ms)),
    };
  };
}
