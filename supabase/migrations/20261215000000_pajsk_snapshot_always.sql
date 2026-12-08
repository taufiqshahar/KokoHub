-- PAJSK monthly snapshots no longer depend on the e-mail switches.
--
-- The Laporan Kemajuan PAJSK is built from the snapshot each monthly run stores.
-- Until now a school was only "due" when an e-mail was on, so a school that turned
-- both off reached November with an empty report: the very month the PK decides
-- on budget and renewal. Every school with a usable plan is now due each month.
--
-- Nothing extra is sent: pajsk_digest_enqueue already records the PK row as
-- skipped ("Laporan kepada PK dimatikan") and makes advisor rows only when that
-- switch is on and the school has Pro. That skipped row is the month's marker, so
-- the run stays once a month per school, and the Edge Function stores the
-- snapshot whenever the month is recorded.
create or replace function public.pajsk_digest_due(p_now timestamptz default now(), p_limit integer default 20)
returns table (school_id uuid, school_name text, year smallint, month text, pro boolean, advisors boolean, recipients text[])
language plpgsql stable security definer set search_path = '' as $$
declare
  v_local timestamp := p_now at time zone 'Asia/Kuala_Lumpur';
begin
  if extract(hour from v_local) not between 8 and 19
     or extract(month from v_local) not between 3 and 11 then
    return;
  end if;

  return query
  select x.id, x.name, x.current_year, app.pajsk_digest_month(p_now), x.pro,
         x.pajsk_digest_advisors and x.pro, app.billing_recipients(x.id)
  from (select s.*, app.pajsk_pro_at(s.id, p_now) as pro from public.schools s) x
  -- locked (expired past grace) schools get renewal e-mails, not this run
  where (x.plan_expires_at is null or p_now <= x.plan_expires_at + interval '14 days')
    and not exists (
      select 1 from public.billing_notifications n
      where n.dedupe_key = 'pajsk_digest:' || x.id || ':' || app.pajsk_digest_month(p_now))
  order by x.id
  limit greatest(1, least(p_limit, 100));
end $$;

revoke all on function public.pajsk_digest_due from public, anon, authenticated;
grant execute on function public.pajsk_digest_due to service_role;
