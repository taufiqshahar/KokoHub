-- PAJSK digest snapshots: service role only, latest of the same year, replace, retention.
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\pset format unaligned

\set rita  '''51515151-5151-5151-5151-515151515151'''

set role authenticated;
select t_login(:rita, 'rita@sekolah-r.edu.my');
select create_school('smk kemajuan', 'menengah', 2027::smallint, 'Rita Admin') as sr \gset

-- 1. Staff can neither read nor write snapshots -------------------------------------
select t_expect_fail(format('select pajsk_digest_previous(%L, 2027::smallint)', :'sr'), 'staff cannot read snapshots via RPC');
select t_expect_fail('select * from pajsk_digest_snapshots', 'staff cannot read the table');
select t_expect_fail(format('select pajsk_digest_snapshot(%L, %L, 2027::smallint, %L)', :'sr', '2027-03', '{"grades":{},"near":[]}'),
  'staff cannot write snapshots');

-- 2. Service role --------------------------------------------------------------------
set role service_role;
select t_assert(pajsk_digest_previous(:'sr', 2027::smallint) is null, 'first month: no previous snapshot');
select t_expect_fail(format('select pajsk_digest_snapshot(%L, %L, 2027::smallint, %L)', :'sr', '2027-3', '{"grades":{},"near":[]}'), 'bad month');
select t_expect_fail(format('select pajsk_digest_snapshot(%L, %L, 2027::smallint, %L)', :'sr', '2027-03', '{"grades":[]}'), 'bad shape');

select pajsk_digest_snapshot(:'sr', '2026-10', 2026::smallint, '{"grades":{"a":[50,"C"]},"near":["a"]}');
select pajsk_digest_snapshot(:'sr', '2027-03', 2027::smallint, '{"grades":{"a":[55,"C"]},"near":["a"]}');
select pajsk_digest_snapshot(:'sr', '2027-04', 2027::smallint, '{"grades":{"a":[58,"C"]},"near":[]}');
select t_assert(pajsk_digest_previous(:'sr', 2027::smallint) = '{"month":"2027-04","data":{"grades":{"a":[58,"C"]},"near":[]}}',
  'latest snapshot of the same school year');
select t_assert(pajsk_digest_previous(:'sr', 2026::smallint) ->> 'month' = '2026-10', 'years are kept apart');

select pajsk_digest_snapshot(:'sr', '2027-04', 2027::smallint, '{"grades":{"a":[61,"B"]},"near":[]}');
select t_assert((select count(*) = 3 from pajsk_digest_snapshots where school_id = :'sr'), 're-saving a month replaces it');
select t_assert(pajsk_digest_previous(:'sr', 2027::smallint) #>> '{data,grades,a,1}' = 'B', '... with the new data');

select pajsk_digest_snapshot(:'sr', '2028-11', 2028::smallint, '{"grades":{},"near":[]}');
select t_assert((select string_agg(month, ',' order by month) = '2027-03,2027-04,2028-11' from pajsk_digest_snapshots where school_id = :'sr'),
  'snapshots older than two years are deleted');
reset role;

delete from schools where id = :'sr';
select t_assert((select count(*) = 0 from pajsk_digest_snapshots where school_id = :'sr'), 'deleted with the school');
