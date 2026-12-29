-- Volitelné hráčské účty, fáze 1. Postup spuštění je v README v části Účty.
-- Spouští se jednou v SQL editoru, nic v ní není potřeba měnit. Celá proběhne, nebo se nestane nic.

begin;

-- ---- přezdívky ---------------------------------------------------------------
-- Stejná pravidla má hra v src/lib/account/nickname.ts, aby hráči odpověděla hned. Rozhoduje databáze.
-- Že se obě strany shodnou, hlídá tests/database.test.ts.

-- Malá písmena bez diakritiky.
create function public.nickname_fold(name text) returns text
language sql immutable strict set search_path = '' as $$
  select lower(translate(name,
    'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿĀāĂăĄąĆćĈĉĊċČčĎďĐđĒēĔĕĖėĘęĚěĜĝĞğĠġĢģĤĥĦħĨĩĪīĬĭĮįİıĲĳĴĵĶķĸĹĺĻļĽľĿŀŁłŃńŅņŇňŉŊŋŌōŎŏŐőŒœŔŕŖŗŘřŚśŜŝŞşŠšŢţŤťŦŧŨũŪūŬŭŮůŰűŲųŴŵŶŷŸŹźŻżŽž',
    'aaaaaaaceeeeiiiidnoooooouuuuytsaaaaaaaceeeeiiiidnoooooouuuuytyaaaaaaccccccccddddeeeeeeeeeegggggggghhhhiiiiiiiiiiiijjkkkllllllllllnnnnnnnnnoooooooorrrrrrssssssssttttttuuuuuuuuuuuuwwyyyzzzzzz'));
$$;

-- Podle tohohle se přezdívky porovnávají: „Žlutý Míček“ a „zluty.micek“ jsou jedna a ta samá.
create function public.nickname_key(name text) returns text
language sql immutable strict set search_path = '' as $$
  select regexp_replace(public.nickname_fold(name), '[^a-z0-9]', '', 'g');
$$;

-- Číslice místo písmen a opakovaná písmena nikoho neoklamou.
create function public.nickname_bare(name text) returns text
language sql immutable strict set search_path = '' as $$
  select regexp_replace(translate(public.nickname_fold(name), '013457', 'oieast'), '(.)\1+', '\1', 'g');
$$;

create function public.nickname_ok(name text) returns boolean
language sql immutable strict set search_path = '' as $$
  select char_length(name) between 3 and 16
    -- Písmena a číslice, mezi nimi po jedné mezeře, tečce, pomlčce nebo podtržítku.
    and name ~ '^[A-Za-z0-9À-ÖØ-öø-ž]+([ ._-][A-Za-z0-9À-ÖØ-öø-ž]+)*$'
    and public.nickname_fold(name) ~ '[a-z]'
    -- Nesmí být ani uvnitř jiného slova.
    and not exists (select 1 from unnest(array[
    'kurv', 'zmrd', 'mrdk', 'mrdat', 'jebat', 'jeban', 'vyjeb', 'zajeb', 'kokot', 'curak', 'pizda', 'picus', 'hovno',
    'hajzl', 'prdel', 'sracka', 'debil', 'buzerant', 'buzna', 'fuck', 'bitch', 'nigger', 'nigga', 'faggot', 'whore',
    'asshole', 'dickhead', 'bullshit', 'motherf', 'penis', 'vagina', 'pussy', 'wanker', 'bastard', 'hitler',
    'nacist', 'holocaust', 'pedofil', 'paedo', 'porn', 'golfingers', 'administrator', 'moderator'
    ]) as word where position(public.nickname_bare(word) in regexp_replace(public.nickname_bare(name), '[^a-z]', '', 'g')) > 0)
    -- Jako součást jiného slova nevadí (Špičák, Scunthorpe), samy o sobě ano.
    and not exists (select 1 from unnest(array[
    'pica', 'pice', 'kunda', 'mrd', 'jebu', 'negr', 'cigos', 'buzik', 'shit', 'cunt', 'slut', 'cock', 'twat',
    'rape', 'rapist', 'nazi', 'heil', 'pedo', 'admin', 'podpora', 'support'
    ]) as word where public.nickname_bare(word) in (
      select regexp_split_to_table(public.nickname_bare(name), '[^a-z]+')
      union all select regexp_split_to_table(regexp_replace(public.nickname_fold(name), '(.)\1+', '\1', 'g'), '[^a-z]+')
      union all select regexp_replace(public.nickname_bare(name), '[^a-z]', '', 'g')
    ));
$$;

-- ---- tabulky -----------------------------------------------------------------

-- Jediné, co vidí i ostatní: přezdívka. E-mail je jen v auth.users, tam se nikdo jiný nedostane.
create table public.profiles (
  id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  nickname text not null constraint nickname_allowed check (public.nickname_ok(nickname)),
  created_at timestamptz not null default now()
);
create unique index nickname_taken on public.profiles (public.nickname_key(nickname));

create function public.total(numbers smallint[]) returns integer
language sql immutable strict set search_path = '' as $$
  select coalesce(sum(n), 0)::integer from unnest(numbers) as n;
$$;

-- Dohraná kola, jamka po jamce i s pary, které na hřišti v té době platily. Řádek vzniká jednou a už se nemění.
-- Součty počítá databáze, takže s jamkami vždycky sedí.
create table public.rounds (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  course_id text not null check (course_id ~ '^[a-z0-9-]{1,40}$'),
  scores smallint[] not null check (cardinality(scores) between 1 and 36 and 1 <= all (scores) and 999 >= all (scores)),
  pars smallint[] not null check (3 <= all (pars) and 6 >= all (pars)),
  strokes integer generated always as (public.total(scores)) stored,
  par integer generated always as (public.total(pars)) stored,
  finished_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (cardinality(scores) = cardinality(pars)),
  check (array_position(scores, null) is null and array_position(pars, null) is null)
);
create index rounds_of_player on public.rounds (user_id, finished_at desc);

-- Nejlepší skóre na každém hřišti. Není to jen výběr z kol: hráč ho mohl zahrát, než hra začala kola ukládat.
create table public.bests (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  course_id text not null check (course_id ~ '^[a-z0-9-]{1,40}$'),
  strokes integer not null check (strokes between 1 and 9999),
  played_on date not null,
  primary key (user_id, course_id)
);

-- Rozehrané kolo na každém hřišti. Prázdný stav znamená, že kolo skončilo nebo ho hráč začal znovu,
-- jinak by ho jiné zařízení vrátilo zpátky.
create table public.open_rounds (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  course_id text not null check (course_id ~ '^[a-z0-9-]{1,40}$'),
  state jsonb check (jsonb_typeof(state) = 'object' and length(state::text) <= 8000),
  changed_at timestamptz not null,
  primary key (user_id, course_id)
);

-- Šatník a nastavení.
create table public.belongings (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('outfit', 'settings')),
  value jsonb not null check (jsonb_typeof(value) = 'object' and length(value::text) <= 8000),
  changed_at timestamptz not null,
  primary key (user_id, kind)
);

-- ---- konflikty mezi zařízeními -------------------------------------------------

-- Platí poslední změna. Co přijde pozdě ze zařízení, které bylo bez připojení, nic novějšího nepřepíše.
create function public.keep_latest() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- Hodiny napřed by jinak vyhrávaly pořád.
  new.changed_at := least(new.changed_at, now());
  if tg_op = 'UPDATE' and new.changed_at <= old.changed_at then return old; end if;
  return new;
end;
$$;
create trigger keep_latest before insert or update on public.open_rounds for each row execute function public.keep_latest();
create trigger keep_latest before insert or update on public.belongings for each row execute function public.keep_latest();

-- Nejlepší skóre se nikdy nezhorší.
create function public.keep_better() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.strokes >= old.strokes then return old; end if;
  return new;
end;
$$;
create trigger keep_better before update on public.bests for each row execute function public.keep_better();

-- ---- kdo co smí ----------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.rounds enable row level security;
alter table public.bests enable row level security;
alter table public.open_rounds enable row level security;
alter table public.belongings enable row level security;

-- Nejdřív nikdo nic, potom jen to, co hra opravdu potřebuje. Mazat se dá jen celý účet, viz delete_account.
revoke all on public.profiles, public.rounds, public.bests, public.open_rounds, public.belongings from public, anon, authenticated;
grant select (id, nickname) on public.profiles to anon, authenticated;
grant insert (id, nickname), update (id, nickname) on public.profiles to authenticated;
grant select, insert on public.rounds to authenticated;
grant select, insert, update on public.bests, public.open_rounds, public.belongings to authenticated;

create policy "Přezdívky vidí všichni" on public.profiles for select to anon, authenticated using (true);
create policy "Svůj profil zakládá hráč" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy "Svůj profil mění hráč" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "Svoje kola čte hráč" on public.rounds for select to authenticated using ((select auth.uid()) = user_id);
create policy "Svoje kola přidává hráč" on public.rounds for insert to authenticated with check ((select auth.uid()) = user_id);

create policy "Jen svoje" on public.bests for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Jen svoje" on public.open_rounds for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Jen svoje" on public.belongings for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ---- smazání účtu ----------------------------------------------------------------

-- Smaže přihlášeného hráče i s e-mailem. Všechny tabulky výš na něm visí, takže zmizí s ním.
-- Běží s právy vlastníka databáze, proto nic nepřijímá: smazat jde vždycky jen sebe.
create function public.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  delete from auth.users where id = auth.uid();
end;
$$;
revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;

commit;
