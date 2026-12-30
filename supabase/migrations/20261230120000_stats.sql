-- Statistiky a úspěchy. Postup spuštění je v README v části Účty.
-- Spouští se jednou v SQL editoru, až po 20261229120000_accounts.sql, a nic v ní není potřeba měnit.
-- Celá proběhne, nebo se nestane nic. Kol, která v databázi už jsou, se nijak nedotkne.

begin;

-- ---- rány každého kola ---------------------------------------------------------
-- Jedna řádka na kolo zůstává, přibývají k ní jen jamky popsané po ranách. Zápis vysvětluje src/game/log.ts:
-- 4 znaky na jamku (počasí, denní doba, vítr) a 6 znaků na ránu (hůl, odkud, kam, délka), všechno v šestatřicítkové soustavě.
-- Prázdný text je jamka, o které se ví jen skóre. Jamka na čtyři rány má 28 znaků, celé kolo asi půl kilobajtu.

create function public.log_ok(log text[], holes integer) returns boolean
language sql immutable set search_path = '' as $$
  select log is null or (
    cardinality(log) = holes
    and array_position(log, null) is null
    -- Dlouhá jamka má nejvýš 40 ran, delší hra neposílá.
    and not exists (select 1 from unnest(log) as hole where hole !~ '^([0-9a-z]{4}([0-9a-z]{6}){1,40})?$')
  );
$$;

alter table public.rounds
  -- Kolo, které hráč začal znovu dřív, než ho dohrál, se jako kolo nepočítá, ale jeho jamky ano.
  add column complete boolean not null default true,
  add column log text[] constraint log_allowed check (public.log_ok(log, cardinality(scores)));

-- Zařízení se ptá jen na kola, která přibyla od minula.
create index rounds_by_arrival on public.rounds (user_id, created_at);

-- Čas příchodu píše jen databáze, ne hráč. Pro žebříčky to bude jediný čas, kterému se dá věřit.
revoke insert on public.rounds from authenticated;
grant insert (id, course_id, scores, pars, complete, log, finished_at) on public.rounds to authenticated;

-- ---- úspěchy -------------------------------------------------------------------
-- Jeden řádek na úspěch. Jaké úspěchy jsou a co je k nim potřeba, ví jen hra (src/lib/awards.ts), nový proto migraci nepotřebuje.

create table public.achievements (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  award text not null check (award ~ '^[a-z][a-z0-9-]{1,29}$'),
  earned_at timestamptz not null,
  primary key (user_id, award)
);

-- Platí den, kdy ho hráč získal poprvé, ať přijde z kteréhokoli zařízení. Budoucnost neplatí nikdy.
create function public.keep_first() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.earned_at := least(new.earned_at, now());
  if tg_op = 'UPDATE' and new.earned_at >= old.earned_at then return old; end if;
  return new;
end;
$$;
create trigger keep_first before insert or update on public.achievements for each row execute function public.keep_first();

alter table public.achievements enable row level security;
revoke all on public.achievements from public, anon, authenticated;
grant select, insert, update on public.achievements to authenticated;
create policy "Jen svoje" on public.achievements for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

commit;

-- API se o nových sloupcích dozví hned, jinak až za chvíli.
notify pgrst, 'reload schema';
