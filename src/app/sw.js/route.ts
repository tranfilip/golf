import { makeWorker } from "@/pwa/build";

/** Made once, right after the scripts of the game, whose names it has to know. */
export const dynamic = "force-static";

export async function GET() {
  return new Response(await makeWorker(process.cwd()), { headers: { "Content-Type": "application/javascript; charset=utf-8" } });
}
