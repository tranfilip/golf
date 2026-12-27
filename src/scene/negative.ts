/**
 * Where the picture is painted before it gets onto the canvas. Only Safari needs that.
 *
 * A canvas with smooth edges has four samples of colour, depth and stencil for each of its pixels. Safari 27.0 and 27.1 tell
 * the collector of garbage about all of them with every single picture, as if they had just been asked for: 32 bytes for a
 * pixel, 125 MB for a window on a MacBook (`updateMemoryCost` in WebKit 7625). After two or three pictures the collector
 * thinks that the memory is full and stops the page to look for something to throw away. It finds nothing, and the more the
 * game has in memory, the longer it looks. That comes after the work on the picture, so no clock of the game can see it, and
 * the picture is late. A small page with the same canvas hardly notices.
 *
 * So the canvas gets nothing but its colours, 4 bytes for a pixel, and the samples are kept here. To copy them into the
 * canvas is what Safari does by itself otherwise, with the same command and at the end of the same picture. So neither what
 * can be seen nor the work of the chip is any different.
 */

/** Samples for one pixel, as many as a canvas has. */
const SAMPLES = 4;

export class Negative {
  private readonly c: WebGL2RenderingContext;
  /** The way to the canvas itself. Everybody else gets to the negative when they ask for the canvas. */
  private readonly bind: WebGL2RenderingContext["bindFramebuffer"];
  private readonly frame: WebGLFramebuffer;
  private readonly parts: { to: number; format: number; memory: WebGLRenderbuffer }[];
  private readonly samples: number;
  /** What is of no use any more as soon as it has been copied. */
  private readonly used: number[];
  private width = 0;
  private height = 0;
  /** Whether it is known that the canvas takes these colours. */
  private tried = false;

  constructor(c: WebGL2RenderingContext) {
    this.c = c;
    this.samples = Math.min(SAMPLES, c.getParameter(c.MAX_SAMPLES) as number);
    const frame = (this.frame = c.createFramebuffer());
    this.parts = [
      { to: c.COLOR_ATTACHMENT0, format: c.RGB8, memory: c.createRenderbuffer() },
      { to: c.DEPTH_STENCIL_ATTACHMENT, format: c.DEPTH24_STENCIL8, memory: c.createRenderbuffer() },
    ];
    this.used = this.parts.map(({ to }) => to);
    const bind = (this.bind = c.bindFramebuffer.bind(c));
    const draw = c.drawBuffers.bind(c);
    const front = [c.COLOR_ATTACHMENT0];
    c.bindFramebuffer = (target, to) => bind(target, to ?? frame);
    // The canvas has a name of its own for where its colours go.
    c.drawBuffers = (list) => draw((list as number[])[0] === c.BACK ? front : list);
    bind(c.FRAMEBUFFER, frame);
  }

  /** Makes it as large as the canvas. Called before every picture, and as a rule there is nothing to do. */
  fit(): void {
    const { c, frame, bind, parts, samples } = this;
    const { drawingBufferWidth: width, drawingBufferHeight: height } = c;
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    bind(c.FRAMEBUFFER, frame);
    for (const { to, format, memory } of parts) {
      c.bindRenderbuffer(c.RENDERBUFFER, memory);
      c.renderbufferStorageMultisample(c.RENDERBUFFER, samples, format, width, height);
      c.framebufferRenderbuffer(c.FRAMEBUFFER, to, c.RENDERBUFFER, memory);
    }
    c.bindRenderbuffer(c.RENDERBUFFER, null);
    if (!this.tried) this.agree();
  }
  /**
   * Samples can be copied only into colours of the very same kind. A canvas without transparency has three of them, in Safari
   * as anywhere else. But one that has four would stay black for good, so that is found out once, behind the loading screen.
   */
  private agree(): void {
    const { c, parts } = this;
    this.tried = true;
    while (c.getError());
    this.print();
    if (!c.getError()) return;
    parts[0].format = c.RGBA8;
    this.width = 0;
    this.fit();
  }
  /** Copies the finished picture into the canvas. */
  print(): void {
    const { c, frame, bind, width, height } = this;
    bind(c.READ_FRAMEBUFFER, frame);
    bind(c.DRAW_FRAMEBUFFER, null);
    c.blitFramebuffer(0, 0, width, height, 0, 0, width, height, c.COLOR_BUFFER_BIT, c.NEAREST);
    c.invalidateFramebuffer(c.READ_FRAMEBUFFER, this.used);
    bind(c.FRAMEBUFFER, frame);
  }
  /** Does something that reads the canvas. */
  onCanvas(work: () => void): void {
    const { c, frame, bind } = this;
    bind(c.READ_FRAMEBUFFER, null);
    work();
    bind(c.READ_FRAMEBUFFER, frame);
  }
}
