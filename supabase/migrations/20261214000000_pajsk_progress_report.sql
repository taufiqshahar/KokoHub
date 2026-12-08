-- KokoHub — Laporan Kemajuan PAJSK: the school's own monthly snapshots, for its staff.
--
-- The snapshots stay service-role only as a table; admin and PK read their own school's
-- through this RPC to print the year's progress report (the app compares them with
-- today's live scores). Teachers cannot: the report covers every student and unit.

create function public.pajsk_progress_snapshots(p_school uuid, p_year smallint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_staff(p_school) then
    raise exception 'Hanya PK atau Setiausaha Kokurikulum boleh melihat laporan kemajuan PAJSK.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('month', s.month, 'data', s.data) order by s.month)
    from public.pajsk_digest_snapshots s
    where s.school_id = p_school and s.year = p_year), '[]');
end $$;

revoke all on function public.pajsk_progress_snapshots from public, anon;
grant execute on function public.pajsk_progress_snapshots to authenticated;
