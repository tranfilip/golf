/** Next.js runs this before it loads anything else. The hidden panel needs that, see lib/fibers.ts, and so does a link from an e-mail. Mistakes are caught from here on. */
import { catchBack } from "@/lib/account/back";
import { watchReact } from "@/lib/fibers";
import { setTrap } from "@/lib/report/trap";
import { wantsPanel } from "@/lib/watcher";

catchBack();
setTrap();
if (wantsPanel()) watchReact();
