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

  const now = { calls: 0, faces: 0, corners: 0, sent: 0, made: 0, audio: 0, waits: 0, painted: 0 };
  const memory = { textures: 0, buffers: 0, targets: 0 };
  const programs = { count: 0 };
  const pictures = [];
  const tasks = [];
  const bench = (window.bench = { now, memory, programs, pictures, tasks, dry, view: null });

  // --- graphics chip --------------------------------------------------------
  const gl = WebGL2RenderingContext.prototype;
  const { getParameter } = gl;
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
    own.call(this, p);
  });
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
    if (args.length === 9) holds("textures", getParameter.call(this, 32873), args[3] * args[4] * pointOf(args[2]));
    own.apply(this, args);
  });
  wrap("texSubImage2D", (own) => function (...args) {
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
    const picture = { t, cpu: 0, calls: now.calls, faces: now.faces, corners: now.corners, sent: now.sent, made: now.made, audio: now.audio, automated: now.automated, commits: now.commits, waits: now.waits, painted: now.painted, heap: performance.memory?.usedJSHeapSize ?? 0 };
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
      const drawn = Object.fromEntries(["calls", "faces", "corners", "sent", "made", "audio", "automated", "commits", "waits", "painted"].map((k) => [k, q[k] - p[k]]));
      all.push({ ...drawn, cpu: p.cpu, gap: q.t - p.t, grown: q.heap - p.heap, t: p.t });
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
      sent: mean(by("sent")), made: mean(by("made")), audio: painted.reduce((n, p) => n + p.audio, 0), automated: mean(by("automated")), commits: painted.reduce((n, p) => n + p.commits, 0), waits: all.reduce((n, p) => n + p.waits, 0), painted: all.reduce((n, p) => n + p.painted, 0) / painted.length, gap: at(gaps, 0.5), even: mean(gaps),
      // Whatever the heap grows by between two collections is garbage sooner or later.
      garbage: all.reduce((n, p) => n + Math.max(0, p.grown), 0) / painted.length,
      collected: all.filter((p) => p.grown < -2e5).length,
      long: tasks.filter((k) => k.t >= t0 && k.t <= t1).length, longest: Math.max(0, ...tasks.filter((k) => k.t >= t0 && k.t <= t1).map((k) => k.ms)),
    };
  };
}
