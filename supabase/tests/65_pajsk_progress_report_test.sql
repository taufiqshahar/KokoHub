-- Laporan Kemajuan PAJSK: staff of the school read their snapshots; nobody else does.
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\pset format unaligned

\set sara  '''61616161-6161-6161-6161-616161616161'''
\set tani  '''62626262-6161-6161-6161-616161616161'''
\set umar  '''63636363-6161-6161-6161-616161616161'''

set role authenticated;
select t_login(:sara, 'sara@sekolah-s.edu.my');
select create_school('smk laporan', 'menengah', 2027::smallint, 'Sara Admin') as ss \gset
insert into teachers (school_id, name, email) values (:'ss', 'TANI', 'tani@sekolah-s.edu.my');
select t_login(:tani, 'tani@sekolah-s.edu.my');
select accept_invites() \g /dev/null
select t_login(:umar, 'umar@sekolah-u.edu.my');
select create_school('smk lain', 'menengah', 2027::smallint, 'Umar Admin') \g /dev/null

set role service_role;
select pajsk_digest_snapshot(:'ss', '2027-04', 2027::smallint, '{"grades":{"a":[58,"C"]},"near":["a"]}');
select pajsk_digest_snapshot(:'ss', '2027-03', 2027::smallint, '{"grades":{"a":[55,"C"]},"near":["a"]}');
select pajsk_digest_snapshot(:'ss', '2026-10', 2026::smallint, '{"grades":{},"near":[]}');

set role authenticated;
select t_login(:sara, 'sara@sekolah-s.edu.my');
select t_assert((select jsonb_agg(x ->> 'month') = '["2027-03","2027-04"]'::jsonb
                 from jsonb_array_elements(pajsk_progress_snapshots(:'ss', 2027::smallint)) x),
  'admin reads the year''s snapshots, oldest first, other years excluded');
select t_assert(pajsk_progress_snapshots(:'ss', 2028::smallint) = '[]', 'no snapshots: empty list');
select t_login(:tani, 'tani@sekolah-s.edu.my');
select t_expect_fail(format('select pajsk_progress_snapshots(%L, 2027::smallint)', :'ss'), 'a teacher cannot read them');
select t_login(:umar, 'umar@sekolah-u.edu.my');
select t_expect_fail(format('select pajsk_progress_snapshots(%L, 2027::smallint)', :'ss'), 'another school''s admin cannot read them');
reset role;
