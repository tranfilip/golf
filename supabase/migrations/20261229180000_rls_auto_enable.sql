-- Funkci rls_auto_enable zakládá Supabase, ne hra: spouštěč událostí v databázi přes ni zapíná RLS u nových tabulek.
-- Běží s právy vlastníka a nikdo ji nemá volat přes API. Spouštěči odebrané právo nevadí.
-- V databázi, kde funkce není, se nestane nic.

do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end;
$$;
