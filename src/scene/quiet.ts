/** Players get only the errors of three.js in the console. Its hints, such as those about parts that React Three Fiber still uses, are for the development. */
import { setConsoleFunction } from "three";

if (process.env.NODE_ENV === "production") setConsoleFunction((type, message, ...more) => type === "error" && console.error(message, ...more));
