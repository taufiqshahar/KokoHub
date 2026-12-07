-- PAJSK: rubric confirmation and advisor assessments. Run with: npm run test:db
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\pset format unaligned

\set nora  '''12121212-1212-1212-1212-121212121212'''
\set omar  '''13131313-1313-1313-1313-131313131313'''
\set puspa '''14141414-1414-1414-1414-141414141414'''
\set qayum '''15151515-1515-1515-1515-151515151515'''

set role authenticated;

-- Setup: school P — admin Nora, Omar advises Robotik (KP), Puspa advises nothing. School Q (Qayum).
select t_login(:nora, 'nora@sekolah-p.edu.my');
select create_school('smk pajsk', 'menengah', 2026::smallint, 'Nora Admin') as sp \gset
select import_students(:'sp', 2026::smallint, '[
  {"name":"Murid Robot","grade":2,"class_name":"2 Arif","gender":"L","units":{"KP":"Kelab Robotik","SP":"Catur"}},
  {"name":"Murid Catur","grade":2,"class_name":"2 Arif","gender":"P","units":{"SP":"Catur"}}
]'::jsonb) \g /dev/null
select id as s_robot from students where school_id = :'sp' and name = 'MURID ROBOT' \gset
select id as s_catur from students where school_id = :'sp' and name = 'MURID CATUR' \gset
select id as u_robotik from units where school_id = :'sp' and name = 'KELAB ROBOTIK' \gset
insert into teachers (school_id, name, email) values (:'sp', 'OMAR', 'omar@sekolah-p.edu.my') returning id as t_omar \gset
insert into teachers (school_id, name, email) values (:'sp', 'PUSPA', 'puspa@sekolah-p.edu.my');
insert into unit_advisors (school_id, unit_id, teacher_id, year) values (:'sp', :'u_robotik', :'t_omar', 2026);
select t_login(:omar, 'omar@sekolah-p.edu.my');
select accept_invites() \g /dev/null
select t_login(:puspa, 'puspa@sekolah-p.edu.my');
select accept_invites() \g /dev/null
select t_login(:qayum, 'qayum@sekolah-q.edu.my');
select create_school('sk q', 'rendah', 2026::smallint, 'Qayum Admin') \g /dev/null

\set rubric '''{"version":2,"max":{"jawatan":10,"peringkat":20,"komitmen":10,"sumbangan":10,"kehadiran":40,"pencapaian":20}}'''

-- 1. Rubric --------------------------------------------------------------------
select t_login(:omar, 'omar@sekolah-p.edu.my');
select t_expect_fail(format($q$select save_pajsk_rubric('%s', 2026::smallint, %L::jsonb, true)$q$, :'sp', :rubric), 'teacher cannot change or confirm the rubric');
select t_login(:qayum, 'qayum@sekolah-q.edu.my');
select t_expect_fail(format($q$select save_pajsk_rubric('%s', 2026::smallint, %L::jsonb, false)$q$, :'sp', :rubric), 'other school cannot write the rubric');

select t_login(:nora, 'nora@sekolah-p.edu.my');
select t_expect_fail(format($q$select save_pajsk_rubric('%s', 2026::smallint, '[]'::jsonb, false)$q$, :'sp'), 'rubric must be an object');
select t_expect_fail(format($q$select save_pajsk_rubric('%s', 2026::smallint, '{"version":3,"max":{}}'::jsonb, false)$q$, :'sp'), 'unknown rubric version rejected');
select t_expect_fail(format($q$select save_pajsk_rubric('%s', 2026::smallint, '{"version":1,"max":{}}'::jsonb, false)$q$, :'sp'), 'old (unverified) rubric format can no longer be saved');
select t_expect_fail(format($q$select save_pajsk_rubric('%s', 2026::smallint, %L::jsonb, false)$q$, :'sp',
  json_build_object('version', 2, 'max', json_build_object(), 'pad', repeat('x', 40000))::text), 'oversized rubric rejected');
select save_pajsk_rubric(:'sp', 2026::smallint, :rubric::jsonb, false) \g /dev/null
select t_assert((select confirmed_at is null and updated_by = :nora::uuid from pajsk_rubrics where school_id = :'sp'), 'draft rubric saved, not confirmed');
select save_pajsk_rubric(:'sp', 2026::smallint, :rubric::jsonb, true) \g /dev/null
select t_assert((select confirmed_at is not null and confirmed_by = :nora::uuid from pajsk_rubrics where school_id = :'sp'), 'staff confirms the rubric');
select save_pajsk_rubric(:'sp', 2026::smallint, jsonb_set(:rubric::jsonb, '{memberMarks}', '2'), false) \g /dev/null
select t_assert((select confirmed_at is null and rubric ->> 'memberMarks' = '2' from pajsk_rubrics where school_id = :'sp'), 'editing a confirmed rubric clears the confirmation');
select t_assert((select count(*) = 1 from pajsk_rubrics where school_id = :'sp'), 'one rubric per school and year');
select t_expect_fail(format($q$update pajsk_rubrics set confirmed_at = now(), confirmed_by = '%s'$q$, :omar), 'no direct update (confirmation only via RPC)');

select t_login(:omar, 'omar@sekolah-p.edu.my');
select t_assert((select count(*) = 1 from pajsk_rubrics), 'teachers can read the rubric');
select t_login(:qayum, 'qayum@sekolah-q.edu.my');
select t_assert((select count(*) = 0 from pajsk_rubrics), 'other school cannot read it');

-- 2. Assessments ---------------------------------------------------------------
select t_login(:omar, 'omar@sekolah-p.edu.my');
select t_assert(save_pajsk_assessments(:'sp', 2026::smallint, jsonb_build_array(
  jsonb_build_object('student_id', :'s_robot', 'component', 'KP', 'komitmen', 8, 'sumbangan', 7, 'note', '  Aktif  '))) = 1,
  'advisor assesses a member of their unit');
select t_assert((select komitmen = 8 and sumbangan = 7 and note = 'Aktif' and updated_by = :omar::uuid
                 from pajsk_assessments where student_id = :'s_robot'), 'assessment stored and trimmed');
select save_pajsk_assessments(:'sp', 2026::smallint, jsonb_build_array(
  jsonb_build_object('student_id', :'s_robot', 'component', 'KP', 'komitmen', 9, 'sumbangan', null))) \g /dev/null
select t_assert((select komitmen = 9 and sumbangan is null and count(*) over () = 1 from pajsk_assessments where student_id = :'s_robot'),
  'resave updates the same row; null clears a mark (not assessed)');
select t_expect_fail(format($q$select save_pajsk_assessments('%s', 2026::smallint, '[{"student_id":"%s","component":"SP","komitmen":5}]')$q$, :'sp', :'s_robot'),
  'advisor cannot assess the student in another unit''s component');
select t_expect_fail(format($q$select save_pajsk_assessments('%s', 2026::smallint, '[{"student_id":"%s","component":"KP","komitmen":5},{"student_id":"%s","component":"SP","komitmen":5}]')$q$, :'sp', :'s_robot', :'s_catur'),
  'batch is all-or-nothing: one forbidden row rejects the batch');
select t_assert((select komitmen = 9 from pajsk_assessments where student_id = :'s_robot'), 'rejected batch left nothing changed');
select t_expect_fail(format($q$select save_pajsk_assessments('%s', 2026::smallint, '[{"student_id":"%s","component":"KP","komitmen":21}]')$q$, :'sp', :'s_robot'), 'out-of-range mark rejected');
select t_expect_fail(format($q$select save_pajsk_assessments('%s', 2026::smallint, '[{"student_id":"%s","component":"RS","komitmen":5}]')$q$, :'sp', :'s_robot'), 'Rumah Sukan is not a PAJSK component');
select t_expect_fail(format($q$select save_pajsk_assessments('%s', 2026::smallint, '{"student_id":"%s"}')$q$, :'sp', :'s_robot'), 'payload must be an array');
select t_expect_fail(format($q$insert into pajsk_assessments (school_id, year, student_id, component, komitmen) values ('%s', 2026, '%s', 'SP', 10)$q$, :'sp', :'s_catur'), 'no direct insert');

select t_login(:puspa, 'puspa@sekolah-p.edu.my');
select t_expect_fail(format($q$select save_pajsk_assessments('%s', 2026::smallint, '[{"student_id":"%s","component":"KP","komitmen":1}]')$q$, :'sp', :'s_robot'), 'non-advisor teacher cannot assess');
select t_assert((select count(*) = 1 from pajsk_assessments), 'non-advisor teacher can still read results');

select t_login(:qayum, 'qayum@sekolah-q.edu.my');
select t_expect_fail(format($q$select save_pajsk_assessments('%s', 2026::smallint, '[{"student_id":"%s","component":"KP","komitmen":1}]')$q$, :'sp', :'s_robot'), 'other school cannot assess');
select t_assert((select count(*) = 0 from pajsk_assessments), 'other school cannot read assessments');
select id as sq from schools where name ilike 'sk q' \gset
select t_expect_fail(format($q$select save_pajsk_assessments('%s', 2026::smallint, '[{"student_id":"%s","component":"KP","komitmen":1}]')$q$, :'sq', :'s_robot'), 'cannot assess another school''s student via own school');

select t_login(:nora, 'nora@sekolah-p.edu.my');
select t_expect_fail(format($q$select save_pajsk_assessments('%s', 2026::smallint, '[{"student_id":"%s","component":"RS","komitmen":5}]')$q$, :'sp', :'s_robot'), 'staff: Rumah Sukan rejected by the table itself');
select t_assert(save_pajsk_assessments(:'sp', 2026::smallint, jsonb_build_array(
  jsonb_build_object('student_id', :'s_catur', 'component', 'SP', 'komitmen', 6, 'sumbangan', 6),
  jsonb_build_object('student_id', :'s_catur', 'component', 'PBB', 'komitmen', 4, 'sumbangan', 4))) = 2,
  'staff assess any student, including a component without membership (OPR-only)');
select t_assert((select count(*) = 4 from audit_log where entity = 'pajsk_assessments'), 'assessment writes are audited');

-- 3. Subscription lock -----------------------------------------------------------
reset role;
update schools set plan_expires_at = now() - interval '20 days' where id = :'sp';
set role authenticated;
select t_login(:nora, 'nora@sekolah-p.edu.my');
select t_assert(save_pajsk_assessments(:'sp', 2026::smallint, jsonb_build_array(
  jsonb_build_object('student_id', :'s_catur', 'component', 'SP', 'komitmen', 7, 'sumbangan', 6))) = 1, 'expired: correcting an existing assessment still works');
select t_expect_fail(format($q$select save_pajsk_assessments('%s', 2026::smallint, '[{"student_id":"%s","component":"SP","komitmen":5}]')$q$, :'sp', :'s_robot'), 'expired: new assessments refused (KH402)');

\echo ALL PAJSK TESTS PASSED
