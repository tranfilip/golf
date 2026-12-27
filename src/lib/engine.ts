/** Safari, and every other browser on an iPhone or iPad: all of them are WebKit inside. */
export const WEBKIT = typeof navigator !== "undefined" && !!navigator.vendor?.startsWith("Apple");
