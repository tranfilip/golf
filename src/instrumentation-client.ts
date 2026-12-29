/** Next.js runs this before it loads anything else. The hidden panel needs that, see lib/fibers.ts, and so does a link from an e-mail. */
import { catchBack } from "@/lib/account/back";
import { watchReact } from "@/lib/fibers";
import { wantsPanel } from "@/lib/watcher";

catchBack();
if (wantsPanel()) watchReact();
