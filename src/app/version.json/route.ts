import { VERSION } from "@/lib/version";

/** Which version is on the server, for games that have been open for a while. Made once with the build. */
export const dynamic = "force-static";

export const GET = () => Response.json({ version: VERSION });
