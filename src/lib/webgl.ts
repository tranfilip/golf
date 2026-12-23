let known: boolean | null = null;

/** Whether the browser can draw the scene at all. */
export function hasWebGL(): boolean {
  if (known !== null) return known;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    known = !!gl;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    known = false;
  }
  return known;
}
