/** What goes over the wire, with a server that is only made up: the way there, the way back, and a database without the newest migration. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KEY, loadAwards, loadHistory, read, recordBest, recordRound } from "../src/lib/storage.ts";

vi.mock("@/lib/quiet", () => ({ quiet: async () => {} }));

type Row = Record<string, unknown>;
const ANNA = { id: "anna", email: "anna@example.com" };
const disk = new Map<string, string>();
let asked: { method: string; table: string; query: URLSearchParams; body: Row[] }[] = [];
/** Rows of the account, and what the database knows. */
let tables: Record<string, Row[]>;
let old: boolean;

beforeEach(() => {
  disk.clear();
  asked = [];
  tables = {};
  old = false;
  const localStorage = {
    getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k),
    key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; },
  };
  vi.stubGlobal("window", { localStorage });
  vi.stubGlobal("navigator", { language: "cs", userAgent: "" });
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "sb_publishable_x");
  vi.stubGlobal("fetch", async (address: string, init: RequestInit = {}) => {
    const url = new URL(String(address));
    const table = url.pathname.split("/").pop()!;
    const method = init.method ?? "GET";
    const body = init.body ? (JSON.parse(String(init.body)) as Row[]) : [];
    asked.push({ method, table, query: url.searchParams, body });
    const answer = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
    if (old && table === "achievements") return answer(404, { code: "PGRST205", message: "Could not find the table" });
    if (old && table === "rounds") return answer(400, { code: method === "GET" ? "42703" : "PGRST204", message: "Could not find the column" });
    return method === "GET" ? answer(200, tables[table] ?? []) : new Response(null, { status: 201 });
  });
  vi.resetModules();
});
afterEach(() => vi.unstubAllEnvs());

async function start() {
  const { SESSION } = await import("../src/lib/account/config.ts");
  disk.set(SESSION, JSON.stringify({ user: ANNA }));
  const { db } = await import("../src/lib/account/client.ts");
  vi.spyOn(db.auth, "getSession").mockResolvedValue({ data: { session: { user: ANNA } }, error: null } as never);
  return import("../src/lib/account/sync.ts");
}
const sent = (table: string) => asked.filter((a) => a.method === "POST" && a.table === table).flatMap((a) => a.body);

describe("the account and a device", () => {
  it("exchange rounds with their strokes, and achievements", async () => {
    const { syncAll, sendRound } = await start();
    recordRound("usti", [4, 5], [4, 4], ["110s0521s0a2h0m8", "nonsense"]);
    recordRound("usti", [4], [4], ["110s0521s0a2h0m8"], true);
    tables.rounds = [{ id: "far", course_id: "hluboka", scores: [3], pars: [4], complete: true, log: [""], finished_at: "2026-12-01T10:00:00+00:00", created_at: "2026-12-02T10:00:00.5+00:00" }];
    tables.achievements = [{ award: "eagle", earned_at: "2026-11-01T10:00:00+00:00" }];
    expect(await syncAll(() => true)).toBe(true);
    // One bad letter does not hold up the round.
    expect(sent("rounds").map((r) => [r.course_id, r.complete, r.log])).toEqual([["usti", true, null], ["usti", false, ["110s0521s0a2h0m8"]]]);
    expect(loadHistory().map((r) => [r.courseId, r.sent])).toEqual([["hluboka", true], ["usti", true], ["usti", true]]);
    // The birdie was made on another device, and nobody there knew of achievements yet.
    expect(loadAwards()).toMatchObject({ eagle: { at: Date.parse("2026-11-01T10:00:00Z"), sent: true }, birdie: { at: Date.parse("2026-12-01T10:00:00Z"), sent: true } });
    expect(sent("achievements").map((a) => a.award).sort()).toEqual(["birdie", "par", "round"]);
    expect(read(KEY.owner)).toMatchObject({ id: "anna", seen: "2026-12-02T10:00:00.5+00:00" });

    // The next time only what is new.
    asked = [];
    tables = {};
    expect(await syncAll(() => true)).toBe(false);
    expect(asked.every((a) => a.method === "GET")).toBe(true);
    expect(asked.find((a) => a.table === "rounds")!.query.get("created_at")).toBe("gt.2026-12-02T09:50:00.500Z");
    expect(loadHistory()).toHaveLength(3);

    asked = [];
    recordRound("usti", [4], [4]);
    await sendRound("usti");
    expect(asked.map((a) => [a.method, a.table, a.body.length])).toEqual([["POST", "rounds", 1]]);
    expect(loadHistory().every((r) => r.sent)).toBe(true);
    expect(read(KEY.owner)).toMatchObject({ seen: "2026-12-02T10:00:00.5+00:00" });
  });

  it("get the nickname that has been changed on another device, but keep one that is newer here", async () => {
    const { syncAll } = await start();
    const { useAccount } = await import("../src/lib/account/state.ts");
    tables.profiles = [{ nickname: "Tiger" }];
    await syncAll(() => true);
    expect([useAccount.getState().nickname, read(KEY.owner)]).toMatchObject(["Tiger", { nickname: "Tiger" }]);
    // Saved here after the account has been asked and before its answer is used.
    let looks = 0;
    await syncAll(() => (++looks === 2 && useAccount.setState({ nickname: "Newer" }), true));
    expect(useAccount.getState().nickname).toBe("Newer");
    tables.profiles = [{ nickname: "Newest" }];
    await syncAll(() => true);
    expect([useAccount.getState().nickname, read(KEY.owner)]).toMatchObject(["Newest", { nickname: "Newest" }]);
  });

  it("do all the rest when the database does not know them yet, and nothing is lost", async () => {
    old = true;
    const { syncAll } = await start();
    recordBest("usti", 9);
    recordRound("usti", [4, 5], [4, 4]);
    await syncAll(() => true);
    expect(sent("bests")).toHaveLength(1);
    expect(loadHistory().map((r) => r.sent)).toEqual([undefined]);
    expect(loadAwards().par.sent).toBeUndefined();
    // The migration has been run.
    old = false;
    asked = [];
    await syncAll(() => true);
    expect([sent("rounds").length, sent("achievements").length > 0]).toEqual([1, true]);
    expect(loadHistory()[0].sent).toBe(true);
    expect(loadAwards().par.sent).toBe(true);
  });
});
