/** Who is signed in, as far as the pages want to know. Reads only what is on the device, the rest is in client.ts and comes when it is needed. */
import { create } from "zustand";
import { read, KEY } from "@/lib/storage";
import { ACCOUNTS, SESSION } from "./config";

export type User = { id: string; email: string };
/** What has gone wrong, in the words of cs.json and en.json. */
export type Trouble = "offline" | "limit" | "expired" | "provider" | "email" | "taken" | "nickname" | "early" | "other";
export type Owner = { id: string; email: string; nickname: string | null; /** When the account and this device were the same the last time, in milliseconds. */ at: number; /** When the last round of all that are here came to the account, by its own clock. */ seen?: string };

type Store = {
  user: User | null;
  nickname: string | null;
  sync: "idle" | "busy" | "failed";
  at: number | null;
  init(): void;
};

export function whoIsIn(): User | null {
  if (!ACCOUNTS) return null;
  try {
    const { user } = JSON.parse(window.localStorage.getItem(SESSION) ?? "{}") as { user?: { id?: unknown; email?: unknown } };
    return typeof user?.id === "string" ? { id: user.id, email: typeof user.email === "string" ? user.email : "" } : null;
  } catch {
    return null;
  }
}
export const signedIn = (): boolean => whoIsIn() !== null;

/** Whose scores and clothes are on this device. It stays so after signing out, see `adopt` in kept.ts. */
export const loadOwner = (): Owner | null => {
  const owner = read<Partial<Owner>>(KEY.owner);
  return typeof owner?.id === "string" ? { id: owner.id, email: owner.email ?? "", nickname: owner.nickname ?? null, at: owner.at ?? 0, ...(owner.seen && { seen: owner.seen }) } : null;
};

export const useAccount = create<Store>((set, get) => ({
  user: null,
  nickname: null,
  sync: "idle",
  at: null,
  init() {
    const [user, owner] = [whoIsIn(), loadOwner()];
    const same = user && owner?.id === user.id ? owner : null;
    // The same player stays the same thing, so that nothing starts anew because of it.
    set({ user: user?.id === get().user?.id ? get().user : user, nickname: same?.nickname ?? null, at: same?.at || null });
  },
}));
