/** Next.js runs this before it loads anything else. Only the hidden panel needs that, see lib/fibers.ts. */
import { watchReact } from "@/lib/fibers";
import { wantsPanel } from "@/lib/watcher";

if (wantsPanel()) watchReact();
