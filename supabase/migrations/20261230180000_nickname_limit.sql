-- Přezdívka jde změnit nejvýš jednou za 7 dní. Postup spuštění je v README v části Účty.
-- Spouští se jednou v SQL editoru, až po 20261230120000_stats.sql, a nic v ní není potřeba měnit.
-- Celá proběhne, nebo se nestane nic. Přezdívky, které hráči už mají, zůstanou.

begin;

-- Prázdné, dokud hráč přezdívku jen nastavil a ještě nezměnil. První nastavení se do limitu nepočítá.
-- Hráči na tenhle sloupec nemají žádné právo: píše ho jen databáze a ostatní ho nevidí.
alter table public.profiles add column nickname_changed_at timestamptz;

create function public.limit_nickname() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.nickname_changed_at := null;
  elsif new.nickname is not distinct from old.nickname then
    new.nickname_changed_at := old.nickname_changed_at;
  elsif old.nickname_changed_at > now() - interval '7 days' then
    -- Podle kódu to hra pozná, viz troubleOf v src/lib/account/client.ts.
    raise exception 'nickname changed less than 7 days ago' using errcode = 'NK001';
  else
    new.nickname_changed_at := now();
  end if;
  return new;
end;
$$;
create trigger limit_nickname before insert or update on public.profiles for each row execute function public.limit_nickname();

-- Kdy půjde přezdívka znovu změnit, prázdné znamená hned.
-- Běží s právy vlastníka databáze, proto nic nepřijímá: hráč se dozví jen svůj čas, cizí nikdy.
create function public.nickname_locked_until() returns timestamptz
language sql stable security definer set search_path = '' as $$
  select nickname_changed_at + interval '7 days' from public.profiles
  where id = auth.uid() and nickname_changed_at > now() - interval '7 days';
$$;
revoke all on function public.nickname_locked_until() from public, anon;
grant execute on function public.nickname_locked_until() to authenticated;

commit;

-- API se o nové funkci dozví hned, jinak až za chvíli.
notify pgrst, 'reload schema';
