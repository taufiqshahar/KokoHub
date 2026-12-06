-- Laporan Tahunan Unit: review permissions and verification workflow. Run with: npm run test:db
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\pset format unaligned

\set fara  '''88888888-8888-8888-8888-888888888888'''
\set gopal '''99999999-9999-9999-9999-999999999999'''
\set hani  '''aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'''
\set ivan  '''bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'''

set role authenticated;

-- Setup: school E with two units; Gopal advises Robotik, Hani advises nothing.
select t_login(:fara, 'fara@sekolah-e.edu.my');
select create_school('smk tahunan', 'menengah', 2026::smallint, 'Fara Admin') as se \gset
select import_students(:'se', 2026::smallint, '[
  {"name":"Murid Satu","grade":2,"class_name":"2 Arif","gender":"L","units":{"KP":"Kelab Robotik","SP":"Catur"}}
]'::jsonb) \g /dev/null
select id as u_robotik from units where school_id = :'se' and name = 'KELAB ROBOTIK' \gset
select id as u_catur from units where school_id = :'se' and name = 'CATUR' \gset
insert into teachers (school_id, name, email) values (:'se', 'GOPAL', 'gopal@sekolah-e.edu.my') returning id as t_gopal \gset
insert into teachers (school_id, name, email) values (:'se', 'HANI', 'hani@sekolah-e.edu.my');
insert into unit_advisors (school_id, unit_id, teacher_id, year) values (:'se', :'u_robotik', :'t_gopal', 2026);
select t_login(:gopal, 'gopal@sekolah-e.edu.my');
select accept_invites() \g /dev/null
select t_login(:hani, 'hani@sekolah-e.edu.my');
select accept_invites() \g /dev/null
select t_login(:ivan, 'ivan@sekolah-f.edu.my');
select create_school('sk luar', 'rendah', 2026::smallint, 'Ivan Admin') \g /dev/null

-- 1. Advisor writes a draft, then submits ---------------------------------
select t_login(:gopal, 'gopal@sekolah-e.edu.my');
select save_unit_review(:'u_robotik', 2026::smallint, 'Ahli aktif dalam pertandingan', '', '', 'draf') as rv \gset
select t_assert((select status = 'draf' and created_by = :gopal::uuid from unit_annual_reviews where id = :'rv'), 'advisor saves a draft review');
select t_expect_fail(format($q$select save_unit_review('%s', 2026::smallint, '', '', '', 'dihantar')$q$, :'u_robotik'), 'cannot submit an empty review');
select t_assert(save_unit_review(:'u_robotik', 2026::smallint, '  Ahli aktif dalam pertandingan  ', 'Kekurangan kit', 'Tambah kit', 'dihantar') = :'rv'::uuid, 'second save updates the same row (one review per unit-year)');
select t_assert((select status = 'dihantar' and strengths = 'Ahli aktif dalam pertandingan' and verified_at is null from unit_annual_reviews where id = :'rv'), 'submitted, text trimmed, not yet verified');
select t_assert((select count(*) = 1 from unit_annual_reviews), 'still exactly one row');
select t_expect_fail(format($q$select save_unit_review('%s', 2026::smallint, 'Cubaan sahkan sendiri', '', '', 'disahkan')$q$, :'u_robotik'), 'advisor cannot verify own review');
select t_expect_fail(format($q$select save_unit_review('%s', 2026::smallint, 'Bukan unit saya sama sekali', '', '', 'draf')$q$, :'u_catur'), 'advisor cannot write review for a unit they do not advise');
select t_expect_fail(format($q$insert into unit_annual_reviews (school_id, unit_id, year, status) values ('%s', '%s', 2027, 'disahkan')$q$, :'se', :'u_robotik'), 'no direct insert (bypassing verification rules)');
select t_expect_fail(format($q$update unit_annual_reviews set status = 'disahkan' where id = '%s'$q$, :'rv'), 'no direct update (verification only via RPC)');

-- 2. Other teacher / other school ------------------------------------------
select t_login(:hani, 'hani@sekolah-e.edu.my');
select t_assert((select count(*) = 1 from unit_annual_reviews), 'non-advisor teacher can read reviews in own school');
select t_expect_fail(format($q$select save_unit_review('%s', 2026::smallint, 'Bukan penasihat unit ini', '', '', 'draf')$q$, :'u_robotik'), 'non-advisor teacher cannot write');
select t_login(:ivan, 'ivan@sekolah-f.edu.my');
select t_assert((select count(*) = 0 from unit_annual_reviews), 'other school cannot read reviews');
select t_expect_fail(format($q$select save_unit_review('%s', 2026::smallint, 'Sekolah lain cuba tulis', '', '', 'draf')$q$, :'u_robotik'), 'other school cannot write');

-- 3. Staff verifies; verified review is frozen for the advisor ----------------
select t_login(:fara, 'fara@sekolah-e.edu.my');
select save_unit_review(:'u_robotik', 2026::smallint, 'Ahli aktif dalam pertandingan', 'Kekurangan kit', 'Tambah kit', 'disahkan') \g /dev/null
select t_assert((select status = 'disahkan' and verified_by = :fara::uuid and verified_at is not null from unit_annual_reviews where id = :'rv'), 'staff verifies, verifier recorded');
select verified_at as first_verified from unit_annual_reviews where id = :'rv' \gset
select save_unit_review(:'u_robotik', 2026::smallint, 'Ahli aktif dalam pertandingan', 'Kekurangan kit robot', 'Tambah kit', 'disahkan') \g /dev/null
select t_assert((select verified_at = :'first_verified'::timestamptz from unit_annual_reviews where id = :'rv'), 'staff typo fix keeps the original verification time');

select t_login(:gopal, 'gopal@sekolah-e.edu.my');
select t_expect_fail(format($q$select save_unit_review('%s', 2026::smallint, 'Ubah selepas disahkan', '', '', 'dihantar')$q$, :'u_robotik'), 'advisor cannot change a verified review');

select t_login(:fara, 'fara@sekolah-e.edu.my');
select save_unit_review(:'u_robotik', 2026::smallint, 'Ahli aktif dalam pertandingan', 'Kekurangan kit robot', 'Tambah kit', 'dihantar') \g /dev/null
select t_assert((select status = 'dihantar' and verified_by is null and verified_at is null from unit_annual_reviews where id = :'rv'), 'staff reopens: verification cleared');
select t_login(:gopal, 'gopal@sekolah-e.edu.my');
select save_unit_review(:'u_robotik', 2026::smallint, 'Ahli aktif dalam pertandingan', 'Kekurangan kit robot', 'Tambah 5 kit baharu', 'dihantar') \g /dev/null
select t_assert((select plans = 'Tambah 5 kit baharu' and updated_by = :gopal::uuid from unit_annual_reviews where id = :'rv'), 'advisor can amend after reopening');

-- 4. Audit + subscription lock ---------------------------------------------
select t_login(:fara, 'fara@sekolah-e.edu.my');
select t_assert((select count(*) >= 5 from audit_log where entity = 'unit_annual_reviews' and entity_id = :'rv'::uuid), 'every change audited');
reset role;
update schools set plan_expires_at = now() - interval '20 days' where id = :'se';
set role authenticated;
select t_login(:fara, 'fara@sekolah-e.edu.my');
select t_expect_fail(format($q$select save_unit_review('%s', 2026::smallint, 'Ulasan baharu selepas tamat', '', '', 'draf')$q$, :'u_catur'), 'expired: new review refused (KH402)');
select save_unit_review(:'u_robotik', 2026::smallint, 'Ahli aktif dalam pertandingan', 'Kekurangan kit robot', 'Tambah 5 kit baharu', 'disahkan') \g /dev/null
select t_assert((select status = 'disahkan' from unit_annual_reviews where id = :'rv'), 'expired: existing review can still be edited and verified');

-- 5. Delete: staff only ------------------------------------------------------
select t_login(:gopal, 'gopal@sekolah-e.edu.my');
delete from unit_annual_reviews where id = :'rv';
select t_assert((select count(*) = 1 from unit_annual_reviews), 'advisor cannot delete');
select t_login(:fara, 'fara@sekolah-e.edu.my');
delete from unit_annual_reviews where id = :'rv';
select t_assert((select count(*) = 0 from unit_annual_reviews), 'staff can delete');

reset role;
\echo 'ALL ANNUAL REVIEW TESTS PASSED'
