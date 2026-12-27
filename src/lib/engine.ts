/** Safari, and every other browser on an iPhone or iPad: all of them are WebKit inside. */
export const WEBKIT = typeof navigator !== "undefined" && !!navigator.vendor?.startsWith("Apple");
/** An iPhone, an iPad or a Mac, whatever the browser. */
export const APPLE = WEBKIT || (typeof navigator !== "undefined" && /Mac/.test(navigator.platform ?? ""));
