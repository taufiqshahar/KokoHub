-- Sijil: issuance, snapshot, revocation and public verification. Run with: npm run test:db
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\pset format unaligned

\set jaya  '''cccccccc-cccc-cccc-cccc-cccccccccccc'''
\set kamal '''dddddddd-dddd-dddd-dddd-dddddddddddd'''
\set lina  '''eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'''
\set mira  '''ffffffff-ffff-ffff-ffff-ffffffffffff'''

set role authenticated;

-- Setup: school G (admin Jaya, teacher Kamal on the programme, teacher Lina not), school H (Mira)
select t_login(:jaya, 'jaya@sekolah-g.edu.my');
select create_school('smk sijil', 'menengah', 2026::smallint, 'Jaya Admin') as sg \gset
select import_students(:'sg', 2026::smallint, '[
  {"name":"Aina Sofea","grade":3,"class_name":"3 Arif","gender":"P","units":{"SP":"Catur"}},
  {"name":"Badrul Hisham","grade":3,"class_name":"3 Arif","gender":"L","units":{"SP":"Catur"}},
  {"name":"Chandra Devi","grade":2,"class_name":"2 Bijak","gender":"P","units":{"SP":"Catur"}}
]'::jsonb) \g /dev/null
select id as s_aina from students where school_id = :'sg' and name = 'AINA SOFEA' \gset
select id as s_badrul from students where school_id = :'sg' and name = 'BADRUL HISHAM' \gset
select id as s_chandra from students where school_id = :'sg' and name = 'CHANDRA DEVI' \gset
insert into teachers (school_id, name, email) values (:'sg', 'KAMAL', 'kamal@sekolah-g.edu.my') returning id as t_kamal \gset
insert into teachers (school_id, name, email) values (:'sg', 'LINA', 'lina@sekolah-g.edu.my');
select save_program(jsonb_build_object(
  'school_id', :'sg', 'year', 2026, 'type', 'kejohanan', 'name', 'Kejohanan Catur Daerah', 'level', 'daerah',
  'start_date', '2026-10-10', 'end_date', '2026-10-11', 'venue', 'SMK Bukit Besi', 'prepared_by_name', 'JAYA',
  'participant_ids', jsonb_build_array(:'s_chandra'),
  'teacher_ids', jsonb_build_array(:'t_kamal'),
  'achievements', jsonb_build_array(
    jsonb_build_object('placement', 'johan', 'kind', 'individu', 'category', 'B15', 'event', 'Catur Kilat', 'student_ids', jsonb_build_array(:'s_aina')),
    jsonb_build_object('placement', 'ketiga', 'kind', 'individu', 'category', 'B15', 'event', 'Catur Rapid', 'student_ids', jsonb_build_array(:'s_aina')),
    jsonb_build_object('placement', 'naib_johan', 'kind', 'berkumpulan', 'event', 'Berpasukan', 'student_ids', jsonb_build_array(:'s_badrul')))
)) as prog \gset
select t_login(:kamal, 'kamal@sekolah-g.edu.my');
select accept_invites() \g /dev/null
select t_login(:lina, 'lina@sekolah-g.edu.my');
select accept_invites() \g /dev/null
select t_login(:mira, 'mira@sekolah-h.edu.my');
select create_school('sk lain sijil', 'rendah', 2026::smallint, 'Mira Admin') \g /dev/null

-- 1. Issuance -----------------------------------------------------------------
select t_login(:lina, 'lina@sekolah-g.edu.my');
select t_expect_fail(format($q$select issue_certificates('%s')$q$, :'prog'), 'teacher not on the programme cannot issue');
select t_login(:mira, 'mira@sekolah-h.edu.my');
select t_expect_fail(format($q$select issue_certificates('%s')$q$, :'prog'), 'other school cannot issue');

select t_login(:kamal, 'kamal@sekolah-g.edu.my');
select t_assert(issue_certificates(:'prog') = 4, 'programme teacher issues 4: Aina x2 (two placements), Badrul x1, Chandra participation');
select t_assert(issue_certificates(:'prog') = 0, 'issuing again is idempotent (reprints keep the same QR)');
select t_assert((select count(*) = 4 from certificates), 'teacher can read certificates of own school');
select t_assert((select count(*) = 0 from certificates where student_id = :'s_aina'::uuid and kind = 'penyertaan'), 'winners get no extra participation certificate');
select t_assert((select array_agg(serial order by seq) = array['SJL-2026-0001','SJL-2026-0002','SJL-2026-0003','SJL-2026-0004'] from certificates), 'serials are sequential per school and year');
select t_assert((select placement = 'johan' and student_name = 'AINA SOFEA' and class_name = '3 ARIF' and program_level = 'daerah' and venue = 'SMK Bukit Besi'
                 from certificates where serial = 'SJL-2026-0001'), 'achievement snapshot (best placement first)');
select t_assert((select kind = 'penyertaan' and placement is null from certificates where student_id = :'s_chandra'::uuid), 'participant gets participation certificate');
select t_assert((select count(distinct token) = 4 and bool_and(token ~ '^[0-9a-f]{32}$') from certificates), 'each certificate has its own 128-bit-hex token');
select t_expect_fail(format($q$insert into certificates (school_id, subject_key, kind, year, seq, serial, school_name, student_name, class_name, program_name, program_level, start_date, venue) values ('%s','x','penyertaan',2026,99,'X','S','N','C','P','sekolah','2026-01-01','V')$q$, :'sg'), 'no direct insert (forged certificate)');
select t_expect_fail(format($q$update certificates set student_name = 'ORANG LAIN' where student_id = '%s'$q$, :'s_chandra'), 'no direct update (certificate is immutable)');

-- 2. Snapshot is immutable: editing the programme does not change issued certificates
select t_login(:jaya, 'jaya@sekolah-g.edu.my');
update programs set name = 'NAMA BAHARU PROGRAM' where id = :'prog';
select t_assert((select bool_and(program_name = 'Kejohanan Catur Daerah') from certificates), 'issued certificates keep the printed programme name');

-- 3. Public verification ------------------------------------------------------
select token as tok from certificates where serial = 'SJL-2026-0001' \gset
set role anon;
select t_assert((verify_certificate(:'tok') ->> 'student_name') = 'AINA SOFEA' and (verify_certificate(:'tok') ->> 'revoked')::boolean = false, 'anonymous verification shows a valid certificate');
select t_assert(verify_certificate(:'tok') ?& array['serial','kind','school_name','program_name','placement','start_date','issued_at']
                and not verify_certificate(:'tok') ?| array['id','school_id','student_id','program_id','token','issued_by','revoked_reason'], 'verification exposes only printed fields (no ids, no token, no internal reason)');
select t_assert(verify_certificate('00000000000000000000000000000000') is null, 'unknown token: not found');
select t_assert(verify_certificate('x'' or ''1''=''1') is null and verify_certificate(upper(:'tok')) is null, 'malformed / case-altered token rejected');
select t_expect_fail('select count(*) from certificates', 'anonymous cannot list certificates');
select t_expect_fail(format($q$select issue_certificates('%s')$q$, :'prog'), 'anonymous cannot issue');
set role authenticated;

-- 4. Revocation and re-issue ---------------------------------------------------
select id as c_chandra from certificates where student_id = :'s_chandra'::uuid \gset
select t_login(:kamal, 'kamal@sekolah-g.edu.my');
select t_expect_fail(format($q$select revoke_certificate('%s', 'Salah nama')$q$, :'c_chandra'), 'teacher cannot revoke');
select t_login(:jaya, 'jaya@sekolah-g.edu.my');
select t_expect_fail(format($q$select revoke_certificate('%s', '')$q$, :'c_chandra'), 'revocation needs a reason');
select revoke_certificate(:'c_chandra', 'Ejaan nama salah') \g /dev/null
select t_expect_fail(format($q$select revoke_certificate('%s', 'Dua kali')$q$, :'c_chandra'), 'cannot revoke twice');
select token as tok_c from certificates where id = :'c_chandra' \gset
set role anon;
select t_assert((verify_certificate(:'tok_c') ->> 'revoked')::boolean, 'revoked certificate verifies as revoked');
set role authenticated;
select t_login(:jaya, 'jaya@sekolah-g.edu.my');
select t_assert(issue_certificates(:'prog') = 1, 're-issue after revocation creates a replacement');
select t_assert((select serial = 'SJL-2026-0005' and token <> :'tok_c' and program_name = 'NAMA BAHARU PROGRAM'
                 from certificates where student_id = :'s_chandra'::uuid and revoked_at is null), 'replacement has new serial, new token and current data');
select t_assert((select count(*) = 6 from audit_log where entity = 'certificates'), 'every issuance (5) and revocation (1) audited');

-- 5. Subscription lock + signatory fields ---------------------------------------
update schools set principal_name = 'TN. HJ. ROSLAN', coco_head_name = 'PN. SITI AMINAH' where id = :'sg';
select t_assert((select principal_name = 'TN. HJ. ROSLAN' from schools where id = :'sg'), 'admin sets signatory names');
reset role;
update schools set plan_expires_at = now() - interval '20 days' where id = :'sg';
set role authenticated;
select t_login(:jaya, 'jaya@sekolah-g.edu.my');
select revoke_certificate((select id from certificates where serial = 'SJL-2026-0005'), 'Ujian tamat') \g /dev/null
select t_expect_fail(format($q$select issue_certificates('%s')$q$, :'prog'), 'expired: new certificates refused (KH402)');
set role anon;
select t_assert(verify_certificate(:'tok') is not null, 'expired school: existing certificates still verify (paper stays valid)');
set role authenticated;

reset role;
\echo 'ALL CERTIFICATE TESTS PASSED'
