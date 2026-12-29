/**
 * What a player may be called. The database has the very same rules and decides, see supabase/migrations: this is only here so
 * that the game can answer at once. tests/database.test.ts makes sure that both agree.
 */

const FROM = "ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿĀāĂăĄąĆćĈĉĊċČčĎďĐđĒēĔĕĖėĘęĚěĜĝĞğĠġĢģĤĥĦħĨĩĪīĬĭĮįİıĲĳĴĵĶķĸĹĺĻļĽľĿŀŁłŃńŅņŇňŉŊŋŌōŎŏŐőŒœŔŕŖŗŘřŚśŜŝŞşŠšŢţŤťŦŧŨũŪūŬŭŮůŰűŲųŴŵŶŷŸŹźŻżŽž";
const TO = "aaaaaaaceeeeiiiidnoooooouuuuytsaaaaaaaceeeeiiiidnoooooouuuuytyaaaaaaccccccccddddeeeeeeeeeegggggggghhhhiiiiiiiiiiiijjkkkllllllllllnnnnnnnnnoooooooorrrrrrssssssssttttttuuuuuuuuuuuuwwyyyzzzzzz";
const letters = new Map([...FROM].map((c, i) => [c, TO[i]]));
const digits: Record<string, string> = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t" };

/** Not even inside of another word. */
const NEVER = [
  "kurv", "zmrd", "mrdk", "mrdat", "jebat", "jeban", "vyjeb", "zajeb", "kokot", "curak", "pizda", "picus", "hovno",
  "hajzl", "prdel", "sracka", "debil", "buzerant", "buzna", "fuck", "bitch", "nigger", "nigga", "faggot", "whore",
  "asshole", "dickhead", "bullshit", "motherf", "penis", "vagina", "pussy", "wanker", "bastard", "hitler",
  "nacist", "holocaust", "pedofil", "paedo", "porn", "golfingers", "administrator", "moderator",
];
/** Fine as a part of another word (Špičák, Scunthorpe), but not on their own. */
const ALONE = [
  "pica", "pice", "kunda", "mrd", "jebu", "negr", "cigos", "buzik", "shit", "cunt", "slut", "cock", "twat",
  "rape", "rapist", "nazi", "heil", "pedo", "admin", "podpora", "support",
];

/** All letters that become this one, for a pattern. */
const alike = (letter: string) => `[${letter}${letter.toUpperCase()}${[...letters].filter(([, to]) => to === letter).map(([from]) => from).join("")}]`;

/** Small letters without accents. */
const fold = (name: string) => [...name].map((c) => letters.get(c) ?? c).join("").toLowerCase();
const once = (text: string) => text.replace(/(.)\1+/g, "$1");
/** Neither digits instead of letters nor letters that are repeated fool anybody. */
const bare = (name: string) => once(fold(name).replace(/[013457]/g, (c) => digits[c]));

export const NICKNAME = { min: 3, max: 16 };
/** How a name is kept: without anything around it, and with an accent and its letter in one. */
export const tidyNickname = (text: string): string => text.normalize("NFC").trim().replace(/\s+/g, " ");

/** What is wrong with a name, null if nothing is. */
export function nicknameTrouble(name: string): "length" | "signs" | "word" | null {
  const long = [...name].length;
  if (long < NICKNAME.min || long > NICKNAME.max) return "length";
  if (!/^[A-Za-z0-9À-ÖØ-öø-ž]+([ ._-][A-Za-z0-9À-ÖØ-öø-ž]+)*$/.test(name) || !/[a-z]/.test(fold(name))) return "signs";
  const all = bare(name).replace(/[^a-z]/g, "");
  const words = new Set([all, ...bare(name).split(/[^a-z]+/), ...once(fold(name)).split(/[^a-z]+/)]);
  return NEVER.some((word) => all.includes(bare(word))) || ALONE.some((word) => words.has(bare(word))) ? "word" : null;
}

/** By this two names are the same: neither capitals nor accents nor what stands between the letters make a difference. */
export const nicknameKey = (name: string): string => fold(name).replace(/[^a-z0-9]/g, "");

/** The most that is added to a name that somebody else has already. */
const LAST = 99;

/** The first name of somebody, as far as it can be a nickname. Empty if nothing of it can. */
export function firstName(data: { given_name?: unknown; full_name?: unknown; name?: unknown } | undefined): string {
  const whole = [data?.given_name, data?.full_name, data?.name].find((name) => typeof name === "string" && name.trim()) as string | undefined;
  const first = tidyNickname(whole ?? "").split(" ")[0].replace(/[^A-Za-z0-9À-ÖØ-öø-ž._-]/g, "").replace(/([._-])[._-]+/g, "$1");
  return cut(first, NICKNAME.max);
}
/** No longer than that, and with nothing but a letter or a digit at both ends. */
const cut = (name: string, long: number) => [...name].slice(0, long).join("").replace(/^[._-]+|[._-]+$/g, "");

/** A pattern for the database that finds every name which could be in the way of `proposeNickname`, and a few others. */
export function rivalsOf(first: string): string {
  // The numbers may take the place of the last two letters.
  const stem = nicknameKey(cut(first, NICKNAME.max - 2));
  return `^${[...stem].map((c) => (/[a-z]/.test(c) ? alike(c) : c)).join("[ ._-]?")}([ ._-]?.){0,2}$`;
}

/** The name itself, or with the first number that makes it free. Null when it is not allowed in any way. */
export function proposeNickname(first: string, rivals: readonly string[]): string | null {
  const taken = new Set(rivals.map(nicknameKey));
  if (nicknameTrouble(first) === "word") return null;
  for (let n = 1; n <= LAST; n++) {
    const end = n > 1 ? String(n) : "";
    const name = cut(first, NICKNAME.max - end.length) + end;
    if (!nicknameTrouble(name) && !taken.has(nicknameKey(name))) return name;
  }
  return null;
}
