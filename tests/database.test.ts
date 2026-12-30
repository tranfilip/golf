/** The migrations in a real Postgres: they run, everybody gets only what is his or hers, and the names follow the rules of the game. */
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { diary } from "../src/game/log.ts";
import { Surf } from "../src/game/surface.ts";
import { nicknameKey, nicknameTrouble, proposeNickname, rivalsOf } from "../src/lib/account/nickname.ts";

const ANNA = "00000000-0000-4000-8000-00000000000a";
const BEN = "00000000-0000-4000-8000-00000000000b";
let db: PGlite;

/** Does something as a player, or as somebody who is not signed in, just as the server of Supabase does. */
async function as<T = Record<string, unknown>>(id: string | null, sql: string, values: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [id ?? ""]);
    await tx.exec(`set local role ${id ? "authenticated" : "anon"}`);
    return (await tx.query<T>(sql, values)).rows;
  });
}

beforeAll(async () => {
  db = new PGlite();
  // What Supabase has there before the first migration. It used to give everything in new tables to everybody, so that is the worst case.
  await db.exec(`
    create role anon; create role authenticated;
    grant usage on schema public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on functions to anon, authenticated;
    create schema auth; grant usage on schema auth to anon, authenticated;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    insert into auth.users values ('${ANNA}', 'anna@example.com'), ('${BEN}', 'ben@example.com');
    create function public.rls_auto_enable() returns event_trigger language plpgsql security definer set search_path = 'pg_catalog' as $$
    declare made record;
    begin
      for made in select object_identity from pg_event_trigger_ddl_commands() where command_tag = 'CREATE TABLE' and schema_name = 'public' loop
        execute format('alter table %s enable row level security', made.object_identity);
      end loop;
    end $$;
    create event trigger ensure_rls on ddl_command_end when tag in ('CREATE TABLE') execute function public.rls_auto_enable();
  `);
  const folder = new URL("../supabase/migrations/", import.meta.url);
  for (const file of readdirSync(folder).sort()) await db.exec(readFileSync(new URL(file, folder), "utf8"));
}, 60_000);

const TABLES = ["profiles", "rounds", "bests", "open_rounds", "belongings", "achievements"];
const NEW_ROUND = "insert into rounds (id, course_id, scores, pars, finished_at) values ($1, 'karlstejn', '{4,5,3}', '{4,4,3}', now())";
const BEST = "insert into bests (course_id, strokes, played_on) values ('karlstejn', $1, '2026-12-01') on conflict (user_id, course_id) do update set strokes = excluded.strokes, played_on = excluded.played_on";
const OPEN = "insert into open_rounds (course_id, state, changed_at) values ('karlstejn', $1, $2) on conflict (user_id, course_id) do update set state = excluded.state, changed_at = excluded.changed_at";
const NAME = "insert into profiles (id, nickname) values ($1, $2) on conflict (id) do update set id = excluded.id, nickname = excluded.nickname";

const AWARD = "insert into achievements (award, earned_at) values ($1, $2) on conflict (user_id, award) do update set award = excluded.award, earned_at = excluded.earned_at";

describe("the names that are in the way of a new one", () => {
  it("are found by the pattern, and are the same for the game and for the database", async () => {
    const names = ["jiri", "J.i.ř.í", "ĴIRÍ 2", "Jiří_99", "Jiřina", "Jan", "Wolfeschlegelst2", "Þór", "Žlutý Míček"];
    const find = async (first: string) =>
      (await db.query<{ n: string }>("select n from unnest($1::text[]) as n where n ~ $2", [names, rivalsOf(first)])).rows.map((r) => r.n);
    expect(await find("Jiří")).toEqual(["jiri", "J.i.ř.í", "ĴIRÍ 2", "Jiří_99", "Jiřina"]);
    expect(await find("Wolfeschlegelste")).toEqual(["Wolfeschlegelst2"]);
    expect(await find("Jean-Luc")).toEqual([]);
    expect(proposeNickname("Jiří", await find("Jiří"))).toBe("Jiří3");
    const { rows } = await db.query<{ key: string }>("select public.nickname_key(n) as key from unnest($1::text[]) as n", [names]);
    expect(rows.map((r) => r.key)).toEqual(names.map(nicknameKey));
  });
});

describe("the database of the accounts", () => {
  it("guards every table", async () => {
    const { rows } = await db.query<{ relname: string }>("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relrowsecurity order by 1");
    const { rows: all } = await db.query<{ relname: string }>("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1");
    expect(rows).toEqual(all);
    expect(all.map((r) => r.relname)).toEqual([...TABLES].sort());
  });

  it("shows everybody only their own things", async () => {
    await as(ANNA, NEW_ROUND, ["10000000-0000-4000-8000-000000000001"]);
    await as(ANNA, BEST, [12]);
    await as(ANNA, OPEN, ['{"v":1}', "2026-12-01T10:00:00Z"]);
    await as(ANNA, "insert into belongings (kind, value, changed_at) values ('outfit', '{}', now())");
    await as(ANNA, AWARD, ["birdie", "2026-12-01T10:00:00Z"]);
    expect(await as(ANNA, "select strokes, par from rounds")).toEqual([{ strokes: 12, par: 11 }]);
    for (const table of TABLES.slice(1)) {
      expect(await as(ANNA, `select course from (select user_id as course from ${table}) as t`), table).toHaveLength(1);
      expect(await as(BEN, `select * from ${table}`), table).toEqual([]);
      await expect(as(null, `select * from ${table}`), table).rejects.toThrow(/permission denied/);
      await expect(as(ANNA, `delete from ${table}`), table).rejects.toThrow(/permission denied/);
    }
  });

  it("lets nobody write for somebody else, or rewrite a round", async () => {
    await expect(as(BEN, `insert into bests (user_id, course_id, strokes, played_on) values ('${ANNA}', 'malevil', 1, '2026-12-01')`)).rejects.toThrow(/row-level security/);
    await as(BEN, `update bests set strokes = 1`);
    expect(await as(ANNA, "select strokes from bests")).toEqual([{ strokes: 12 }]);
    await expect(as(BEN, NAME, [ANNA, "Ben"])).rejects.toThrow(/row-level security/);
    await expect(as(ANNA, "update rounds set finished_at = now()")).rejects.toThrow(/permission denied/);
    await expect(as(null, NEW_ROUND, ["10000000-0000-4000-8000-000000000002"])).rejects.toThrow(/permission denied/);
    await expect(as(ANNA, "insert into rounds (id, course_id, scores, pars, finished_at) values (gen_random_uuid(), 'x', '{4,5}', '{4}', now())")).rejects.toThrow(/check constraint/);
  });

  it("shows the nicknames to everybody and nothing else", async () => {
    await as(ANNA, NAME, [ANNA, "Žlutý Míček"]);
    expect(await as(null, "select id, nickname from profiles")).toEqual([{ id: ANNA, nickname: "Žlutý Míček" }]);
    await expect(as(null, "select created_at from profiles")).rejects.toThrow(/permission denied/);
    await expect(as(BEN, "select email from auth.users")).rejects.toThrow(/permission denied/);
  });

  it("gives a nickname to one player only, however it is written", async () => {
    await expect(as(BEN, NAME, [BEN, "zluty.micek"])).rejects.toMatchObject({ code: "23505" });
    await expect(as(BEN, NAME, [BEN, "Kurva"])).rejects.toMatchObject({ code: "23514" });
    await as(BEN, NAME, [BEN, "Ben"]);
    await as(BEN, NAME, [BEN, "Benjamin"]);
    expect(await as(BEN, "select nickname from profiles where id = auth.uid()")).toEqual([{ nickname: "Benjamin" }]);
  });

  it("lets a nickname be changed once in seven days, and the first one does not count", async () => {
    const until = async (id: string) => (await as<{ at: Date | null }>(id, "select nickname_locked_until() as at"))[0].at;
    // Anna has only set hers, Ben has changed his just now.
    expect(await until(ANNA)).toBeNull();
    expect((await until(BEN))!.getTime() - Date.now()).toBeGreaterThan(6.9 * 86_400_000);
    await expect(as(BEN, NAME, [BEN, "Benny"])).rejects.toMatchObject({ code: "NK001" });
    await expect(as(BEN, "update profiles set nickname = 'Benny' where id = auth.uid()")).rejects.toMatchObject({ code: "NK001" });
    // The same name again is no change, and nobody gets to the time itself.
    await as(BEN, NAME, [BEN, "Benjamin"]);
    await expect(as(BEN, "update profiles set nickname_changed_at = null")).rejects.toThrow(/permission denied/);
    await expect(as(BEN, "select nickname_changed_at from profiles")).rejects.toThrow(/permission denied/);
    await expect(as(BEN, "delete from profiles")).rejects.toThrow(/permission denied/);
    await expect(as(null, "select nickname_locked_until()")).rejects.toThrow(/permission denied/);
    const age = async (days: number) => {
      await db.exec(`alter table profiles disable trigger limit_nickname; update profiles set nickname_changed_at = now() - interval '${days} days' where id = '${BEN}'; alter table profiles enable trigger limit_nickname`);
    };
    await age(6.9);
    await expect(as(BEN, NAME, [BEN, "Benny"])).rejects.toMatchObject({ code: "NK001" });
    await age(7.1);
    expect(await until(BEN)).toBeNull();
    await as(BEN, NAME, [BEN, "Benny"]);
    await expect(as(BEN, NAME, [BEN, "Benjamin"])).rejects.toMatchObject({ code: "NK001" });
    await age(8);
    await as(BEN, NAME, [BEN, "Benjamin"]);
  });

  it("keeps the better score and the last change, whatever comes later", async () => {
    for (const [strokes, now] of [[15, 12], [11, 11], [13, 11]]) {
      await as(ANNA, BEST, [strokes]);
      expect(await as(ANNA, "select strokes from bests")).toEqual([{ strokes: now }]);
    }
    const state = async () => (await as<{ state: { v: number } | null }>(ANNA, "select state from open_rounds"))[0].state;
    await as(ANNA, OPEN, ['{"v":2}', "2026-11-01T10:00:00Z"]);
    expect(await state()).toEqual({ v: 1 });
    await as(ANNA, OPEN, [null, "2026-12-02T10:00:00Z"]);
    expect(await state()).toBeNull();
    // A clock that is ahead does not win for ever.
    await as(ANNA, OPEN, ['{"v":3}', "2099-01-01T10:00:00Z"]);
    expect(await as(ANNA, "select changed_at <= now() as ok from open_rounds")).toEqual([{ ok: true }]);
  });

  it("keeps the first day of an achievement, and none in the future", async () => {
    const day = async () => (await as<{ earned_at: Date }>(ANNA, "select earned_at from achievements where award = 'birdie'"))[0].earned_at.toISOString().slice(0, 10);
    await as(ANNA, AWARD, ["birdie", "2026-12-05T10:00:00Z"]);
    expect(await day()).toBe("2026-12-01");
    await as(ANNA, AWARD, ["birdie", "2026-11-05T10:00:00Z"]);
    expect(await day()).toBe("2026-11-05");
    await as(ANNA, AWARD, ["ace", "2099-01-01T10:00:00Z"]);
    expect(await as(ANNA, "select earned_at <= now() as ok from achievements where award = 'ace'")).toEqual([{ ok: true }]);
    await expect(as(ANNA, AWARD, ["Not an award", "2026-11-05T10:00:00Z"])).rejects.toThrow(/check constraint/);
    await expect(as(BEN, `insert into achievements (user_id, award, earned_at) values ('${ANNA}', 'round', now())`)).rejects.toThrow(/row-level security/);
  });

  it("takes the strokes of a round only as the game writes them, and tells itself when they have come", async () => {
    const add = (log: string[] | null, more = "") =>
      as(ANNA, `insert into rounds (id, course_id, scores, pars, complete, log, finished_at${more && ", created_at"}) values (gen_random_uuid(), 'usti', '{2,5}', '{4,4}', false, $1, now()${more})`, [log]);
    diary.open([], 0);
    diary.note("driver", Surf.Tee, "rest", Surf.Fairway, 230.4, 2.8);
    diary.note("pw", Surf.Fairway, "holed", 0, 80, 1);
    const { log } = diary.write(1, "partly", "day");
    await add([...log, ""]);
    await add(null);
    for (const wrong of [log, [...log, "110s"], [...log, "110S0521s0"], [...log, null as never], ["110s" + "0521s0".repeat(41), ""]]) await expect(add(wrong), String(wrong)).rejects.toThrow(/log_allowed/);
    await add(["110s" + "0521s0".repeat(40), ""]);
    await expect(add(null, ", now()")).rejects.toThrow(/permission denied/);
    expect(await as(ANNA, "select strokes, complete, log from rounds where log[1] = '110s0521s0a2h0m8'")).toEqual([{ strokes: 7, complete: false, log: ["110s0521s0a2h0m8", ""] }]);
  });

  it("lets players run only two functions with the rights of the owner, and those take nothing", async () => {
    const { rows } = await db.query(`
      select proname, pronargs, proconfig, has_function_privilege('anon', oid, 'execute') as anon,
        has_function_privilege('authenticated', oid, 'execute') as player,
        exists (select 1 from aclexplode(coalesce(proacl, acldefault('f', proowner))) where grantee = 0) as everybody
      from pg_proc where pronamespace = 'public'::regnamespace and prosecdef order by proname`);
    expect(rows).toEqual([
      { proname: "delete_account", pronargs: 0, proconfig: ['search_path=""'], anon: false, player: true, everybody: false },
      { proname: "nickname_locked_until", pronargs: 0, proconfig: ['search_path=""'], anon: false, player: true, everybody: false },
      { proname: "rls_auto_enable", pronargs: 0, proconfig: ["search_path=pg_catalog"], anon: false, player: false, everybody: false },
    ]);
  });

  it("still guards new tables by itself", async () => {
    // Made by somebody who may not run the function: the trigger has to work anyway.
    await db.exec("begin; grant create on schema public to authenticated; set local role authenticated; create table public.later (id int)");
    const { rows } = await db.query("select relrowsecurity as guarded from pg_class where oid = 'public.later'::regclass");
    await db.exec("rollback");
    expect(rows).toEqual([{ guarded: true }]);
  });

  it("deletes an account with everything in it, and nobody else's", async () => {
    await expect(as(null, "select delete_account()")).rejects.toThrow(/permission denied/);
    await as(BEN, BEST, [20]);
    await as(ANNA, "select delete_account()");
    expect((await db.query("select email from auth.users")).rows).toEqual([{ email: "ben@example.com" }]);
    for (const table of TABLES.slice(1)) expect((await db.query(`select * from ${table} where user_id = '${ANNA}'`)).rows, table).toEqual([]);
    expect(await as(null, "select nickname from profiles")).toEqual([{ nickname: "Benjamin" }]);
    expect((await db.query("select strokes from bests")).rows).toEqual([{ strokes: 20 }]);
    // Another device may still be signed in for a while.
    await expect(as(ANNA, BEST, [10])).rejects.toMatchObject({ code: "23503" });
  });
});

describe("a nickname", () => {
  const GOOD = ["Filip", "Žlutý Míček", "tiger_77", "J.R", "Špičák", "Picasso", "Hancock", "Yoshitaka", "Therapist", "Kateřina-2", "ÆØÅ", "Müller", "Dick Tracy", "Trapez"];
  const BAD = ["ab", "x".repeat(17), " Filip", "Filip ", "a  b", "12345", "<b>x</b>", "Golf⛳", "r\u030cemen", "Kurva", "KURVÁK", "k.u.r.v.a", "kuuurva", "kurv4", "Píča", "p1ca", "pica 7", "sh1t", "fuck you", "Admin", "admin1", "Golfingers", "Podpora", "N1gg3r", "Hitler88"];

  it("follows the same rules in the game and in the database", async () => {
    const { rows } = await db.query<{ name: string; ok: boolean }>("select name, nickname_ok(name) as ok from unnest($1::text[]) as name", [[...GOOD, ...BAD]]);
    for (const { name, ok } of rows) expect(ok, name).toBe(nicknameTrouble(name) === null);
    for (const name of GOOD) expect(nicknameTrouble(name), name).toBeNull();
    for (const name of BAD) expect(nicknameTrouble(name), name).not.toBeNull();
  });

  it("knows the same words and letters on both sides", () => {
    const words = (text: string, all: RegExp) => [...text.matchAll(all)].map((m) => [...m[1].matchAll(/["'](\w+)["']/g)].map((w) => w[1]));
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
    const folder = "../supabase/migrations/";
    const sql = readdirSync(new URL(folder, import.meta.url)).map((file) => read(folder + file)).join("\n");
    const game = read("../src/lib/account/nickname.ts");
    expect(words(sql, /unnest\(array\[([^\]]+)\]/g)).toEqual(words(game, /(?:NEVER|ALONE) = \[([^\]]+)\]/g));
    for (const name of ["FROM", "TO"]) expect(sql).toContain(`'${game.match(new RegExp(`const ${name} = "(.+)"`))![1]}'`);
  });
});
