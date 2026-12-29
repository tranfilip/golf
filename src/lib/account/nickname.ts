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
