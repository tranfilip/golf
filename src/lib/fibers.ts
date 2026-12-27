/**
 * Tells the hidden panel when React has worked, for how long, and what it has drawn. In a build for the players its own
 * Profiler stays silent. But every build tells the tools for developers what it has just put on the page, and React asks the
 * browser for time in no more than two ways. All of that has to be in place before React is loaded, see
 * instrumentation-client.ts, and it only is when somebody wants the panel.
 */
import { watcher } from "./watcher.ts";

/** What React knows about one thing on the page. Only what is needed here. */
export type Fiber = {
  tag: number;
  type: unknown;
  flags: number;
  child: Fiber | null;
  sibling: Fiber | null;
  return: Fiber | null;
  /** The same thing as it was before. */
  alternate: Fiber | null;
  memoizedProps: { className?: unknown; name?: unknown } | null;
};
type Hook = { supportsFiber: boolean; inject(what: unknown): number; onCommitFiberRoot(id: number, root: { current: Fiber }, ...rest: unknown[]): void } & Record<string, unknown>;

/** Whether React has got in touch, and who wants to hear of what it has drawn. */
export const fibers = { found: false, drawn: null as ((names: string[]) => void) | null };

/** Functions and classes, on their own or wrapped in something. */
const COMPONENTS = new Set([0, 1, 11, 15]);
/** Elements of the page and things in the scene. */
const REAL = new Set([5, 26, 27]);
/** The mark for whatever has really been worked out and not just taken over. */
const WORKED = 1;

const called = ({ type, memoizedProps: props }: Fiber): string =>
  typeof props?.className === "string" && props.className ? `.${props.className.split(" ")[0]}` : String(props?.name || type);
/** The first real thing in a component. */
function inside(fiber: Fiber): Fiber | null {
  for (let f = fiber.child; f; f = f.sibling) {
    const found = REAL.has(f.tag) ? f : inside(f);
    if (found) return found;
  }
  return null;
}
/** Names of components are gone in a build for the players, so one is called after the first thing it consists of, or after what it stands in. */
export function nameOf(fiber: Fiber): string {
  const { displayName, name = "" } = fiber.type as { displayName?: string; name?: string };
  if (displayName) return displayName;
  if (/^[A-Z]\w{3,}$/.test(name)) return name;
  const first = inside(fiber);
  if (first) return called(first);
  let up = fiber.return;
  while (up && !REAL.has(up.tag)) up = up.return;
  return up ? `v ${called(up)}` : "bez obsahu";
}
/** All components that have been worked out for this state of the page. Whatever has the same children as before has not been touched. */
export function drawnIn(now: Fiber, names: string[] = []): string[] {
  const before = now.alternate;
  if (COMPONENTS.has(now.tag) && (!before || now.flags & WORKED)) {
    const name = nameOf(now);
    if (!names.includes(name)) names.push(name);
  }
  if (!before || before.child !== now.child) for (let f = now.child; f; f = f.sibling) drawnIn(f, names);
  return names;
}

/** The same work, but the panel hears how long it takes. */
const heard = (work: () => void) => () => {
  const { begin, end } = watcher;
  if (!begin || !end) return work();
  begin("react");
  try {
    work();
  } finally {
    end();
  }
};

export function watchReact(): void {
  const page = window as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: Hook; setImmediate?(work: () => void): void; queueMicrotask(work: () => void): void };
  // Whoever has those tools has it already, and they go on getting everything.
  let last = 0;
  const hook = (page.__REACT_DEVTOOLS_GLOBAL_HOOK__ ??= { supportsFiber: true, inject: () => ++last, onCommitFiberRoot() {} });
  const { inject, onCommitFiberRoot } = hook;
  hook.inject = (what) => {
    fibers.found = true;
    return inject.call(hook, what);
  };
  hook.onCommitFiberRoot = (id, root, ...rest) => {
    onCommitFiberRoot.call(hook, id, root, ...rest);
    fibers.drawn?.(drawnIn(root.current));
  };
  // What a tap has changed is drawn right after it.
  const right = page.queueMicrotask.bind(window);
  page.queueMicrotask = (work) => right(heard(work));
  // Everything else waits for its turn. React takes this one where there is one, and what it does otherwise is the very same.
  const { port1, port2 } = new MessageChannel();
  const waiting: (() => void)[] = [];
  port1.onmessage = () => waiting.shift()?.();
  page.setImmediate = (work) => {
    waiting.push(heard(work));
    port2.postMessage(null);
  };
}
