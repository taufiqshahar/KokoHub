-- With both PAJSK e-mails off, the school is still due each month (so its snapshot
-- is kept for the Laporan Kemajuan), but nothing is sent.
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\pset format unaligned

\set sara  '''66666666-6161-6161-6161-616161616161'''

set role authenticated;
select t_login(:sara, 'sara@sekolah-s.edu.my');
select create_school('smk senyap', 'menengah', 2027::smallint, 'Sara Admin') as ss \gset
reset role;
update schools set pajsk_digest = false, pajsk_digest_advisors = false, plan_expires_at = null where id = :'ss';

create function pg_temp.due(p_school uuid) returns boolean language sql as $$
  select exists (select 1 from public.pajsk_digest_due('2027-03-02 02:00+00', 100) d where d.school_id = p_school)
$$;

set role service_role;
select t_assert(pg_temp.due(:'ss'), 'both e-mails off: still due this month');
select t_assert((select not d.advisors from pajsk_digest_due('2027-03-02 02:00+00', 100) d where d.school_id = :'ss'),
  '... without advisor digests');
select t_assert(pajsk_digest_enqueue(:'ss', '2027-03', '{"graded":1}',  null,
  format('[{"teacherId":"%s","payload":{}}]', gen_random_uuid())::jsonb) = '{"recorded": true, "pending": 0}',
  'month recorded (the snapshot is then stored), nothing pending');
select t_assert((select string_agg(kind || ':' || status || ':' || coalesce(last_error, ''), ',') = 'pajsk_digest:skipped:Laporan kepada PK dimatikan'
                 from billing_notifications where school_id = :'ss'), 'only the PK marker row, recorded as skipped');
select t_assert(not pg_temp.due(:'ss'), 'not due again the same month');
select t_assert((select count(*) = 0 from billing_claim_notifications(200, '2027-03-02 02:00+00') c where c.school_id = :'ss'),
  'nothing is claimed for sending');
reset role;
