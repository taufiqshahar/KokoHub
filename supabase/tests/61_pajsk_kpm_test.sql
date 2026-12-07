-- PAJSK aligned with KPM: Pro gating, ahli aktif, ekstra kurikulum, jenis penglibatan.
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\pset format unaligned

\set rani  '''21212121-2121-2121-2121-212121212121'''
\set sani  '''22222222-2121-2121-2121-212121212121'''
\set tina  '''23232323-2121-2121-2121-212121212121'''

set role authenticated;

-- Setup: school K — admin Rani, Sani advises Bola Sepak (SP). School L (Tina).
select t_login(:rani, 'rani@sekolah-k.edu.my');
select create_school('smk kpm', 'menengah', 2026::smallint, 'Rani Admin') as sk \gset
select import_students(:'sk', 2026::smallint, '[
  {"name":"Murid Bola","grade":4,"class_name":"4 Bestari","gender":"L","units":{"SP":"Bola Sepak"}},
  {"name":"Murid Sorak","grade":4,"class_name":"4 Bestari","gender":"P","units":{"SP":"Bola Sepak"}}
]'::jsonb) \g /dev/null
select id as s_bola from students where school_id = :'sk' and name = 'MURID BOLA' \gset
select id as s_sorak from students where school_id = :'sk' and name = 'MURID SORAK' \gset
select id as u_bola from units where school_id = :'sk' and name = 'BOLA SEPAK' \gset
insert into teachers (school_id, name, email) values (:'sk', 'SANI', 'sani@sekolah-k.edu.my') returning id as t_sani \gset
insert into unit_advisors (school_id, unit_id, teacher_id, year) values (:'sk', :'u_bola', :'t_sani', 2026);
select t_login(:sani, 'sani@sekolah-k.edu.my');
select accept_invites() \g /dev/null
select t_login(:tina, 'tina@sekolah-l.edu.my');
select create_school('smk l', 'menengah', 2026::smallint, 'Tina Admin') \g /dev/null

\set rubric '''{"version":2,"max":{"jawatan":10,"peringkat":20,"komitmen":10,"sumbangan":10,"kehadiran":40,"pencapaian":20}}'''

-- 1. Pro gating -------------------------------------------------------------------
select t_login(:rani, 'rani@sekolah-k.edu.my');
select t_assert((select count(*) = 2 from billing_plans where tier = 'pro'), 'Pro plans (1 and 3 years) on sale');
select t_assert(app.pajsk_official_allowed(:'sk'), 'trial school has Pro features');
reset role;
update schools set plan = 'basic', plan_expires_at = now() + interval '200 days' where id = :'sk';
set role authenticated;
select t_login(:rani, 'rani@sekolah-k.edu.my');
select t_assert(not app.pajsk_official_allowed(:'sk'), 'basic school has no Pro features');
select t_expect_fail(format($q$select save_pajsk_rubric('%s', 2026::smallint, %L::jsonb, true)$q$, :'sk', :rubric), 'basic plan cannot confirm the rubric (KH403)');
select t_assert((select count(*) = 0 from pajsk_rubrics where school_id = :'sk'), 'refused confirmation saved nothing');
select save_pajsk_rubric(:'sk', 2026::smallint, :rubric::jsonb, false) \g /dev/null
select t_assert((select confirmed_at is null from pajsk_rubrics where school_id = :'sk'), 'basic plan can still keep a draft rubric');

reset role;
update schools set plan = 'pro' where id = :'sk';
set role authenticated;
select t_login(:rani, 'rani@sekolah-k.edu.my');
select save_pajsk_rubric(:'sk', 2026::smallint, :rubric::jsonb, true) \g /dev/null
select t_assert((select confirmed_at is not null from pajsk_rubrics where school_id = :'sk'), 'Pro school confirms the rubric');

reset role;
update schools set plan_expires_at = now() - interval '20 days' where id = :'sk';
set role authenticated;
select t_login(:rani, 'rani@sekolah-k.edu.my');
select t_assert(not app.pajsk_official_allowed(:'sk'), 'expired Pro has no Pro features');
select t_expect_fail(format($q$select save_pajsk_rubric('%s', 2026::smallint, %L::jsonb, true)$q$, :'sk', :rubric), 'expired Pro cannot re-confirm');
reset role;
update schools set plan_expires_at = now() + interval '300 days' where id = :'sk';
set role authenticated;

-- 2. Ahli aktif -------------------------------------------------------------------
select t_login(:sani, 'sani@sekolah-k.edu.my');
select save_pajsk_assessments(:'sk', 2026::smallint, jsonb_build_array(
  jsonb_build_object('student_id', :'s_bola', 'component', 'SP', 'komitmen', 8, 'sumbangan', 10, 'aktif', true),
  jsonb_build_object('student_id', :'s_sorak', 'component', 'SP', 'komitmen', 4))) \g /dev/null
select t_assert((select bool_and(aktif = (student_id = :'s_bola'::uuid)) from pajsk_assessments where school_id = :'sk'),
  'advisor marks ahli aktif; omitted flag means not aktif');

-- 3. Ekstra kurikulum ------------------------------------------------------------------
select t_expect_fail(format($q$select save_pajsk_extras('%s', 2026::smallint, '[{"student_id":"%s","element":"nilam","marks":5}]')$q$, :'sk', :'s_bola'),
  'teacher cannot record ekstra kurikulum');
select t_login(:tina, 'tina@sekolah-l.edu.my');
select t_expect_fail(format($q$select save_pajsk_extras('%s', 2026::smallint, '[{"student_id":"%s","element":"nilam","marks":5}]')$q$, :'sk', :'s_bola'),
  'other school cannot record ekstra kurikulum');
select id as sl from schools where name ilike 'smk l' \gset
select t_expect_fail(format($q$select save_pajsk_extras('%s', 2026::smallint, '[{"student_id":"%s","element":"nilam","marks":5}]')$q$, :'sl', :'s_bola'),
  'cannot record for another school''s student via own school');

select t_login(:rani, 'rani@sekolah-k.edu.my');
select t_assert(save_pajsk_extras(:'sk', 2026::smallint, jsonb_build_array(
  jsonb_build_object('student_id', :'s_bola', 'element', 'perkhidmatan', 'marks', 7, 'note', ' Pengawas '),
  jsonb_build_object('student_id', :'s_sorak', 'element', 'nilam', 'marks', 4))) = 2, 'staff records ekstra kurikulum');
select t_assert((select element = 'perkhidmatan' and marks = 7 and note = 'Pengawas' from pajsk_extras where student_id = :'s_bola'), 'stored and trimmed');
select save_pajsk_extras(:'sk', 2026::smallint, jsonb_build_array(
  jsonb_build_object('student_id', :'s_bola', 'element', 'anugerah_khas', 'marks', 10))) \g /dev/null
select t_assert((select element = 'anugerah_khas' and marks = 10 and count(*) over () = 1 from pajsk_extras where student_id = :'s_bola'),
  'one entry per student and year: resave replaces it');
select t_expect_fail(format($q$select save_pajsk_extras('%s', 2026::smallint, '[{"student_id":"%s","element":"sukan","marks":5}]')$q$, :'sk', :'s_bola'), 'unknown element rejected');
select t_expect_fail(format($q$select save_pajsk_extras('%s', 2026::smallint, '[{"student_id":"%s","element":"nilam","marks":5},{"student_id":"%s","element":"nilam","marks":25}]')$q$, :'sk', :'s_sorak', :'s_bola'),
  'out-of-range marks reject the whole batch');
select t_assert((select marks = 4 from pajsk_extras where student_id = :'s_sorak'), 'rejected batch changed nothing');
select save_pajsk_extras(:'sk', 2026::smallint, jsonb_build_array(jsonb_build_object('student_id', :'s_sorak', 'element', null))) \g /dev/null
select t_assert((select count(*) = 0 from pajsk_extras where student_id = :'s_sorak'), 'null element removes the entry');
select t_expect_fail(format($q$insert into pajsk_extras (school_id, year, student_id, element, marks) values ('%s', 2026, '%s', 'nilam', 3)$q$, :'sk', :'s_sorak'), 'no direct insert');
select t_assert((select count(*) = 4 from audit_log where entity = 'pajsk_extras'), 'ekstra kurikulum writes are audited');

select t_login(:sani, 'sani@sekolah-k.edu.my');
select t_assert((select count(*) = 1 from pajsk_extras), 'teachers can read ekstra kurikulum');
select t_login(:tina, 'tina@sekolah-l.edu.my');
select t_assert((select count(*) = 0 from pajsk_extras), 'other school cannot read it');

-- 4. Jenis penglibatan ------------------------------------------------------------
select t_login(:rani, 'rani@sekolah-k.edu.my');
select save_program(jsonb_build_object(
  'school_id', :'sk', 'year', 2026, 'type', 'kejohanan', 'name', 'MSSD BOLA SEPAK', 'level', 'daerah',
  'start_date', '2026-04-01', 'venue', 'STADIUM', 'prepared_by_name', 'SANI', 'unit_id', :'u_bola',
  'participant_ids', jsonb_build_array(:'s_bola', :'s_sorak'),
  'involvement', jsonb_build_object(:'s_bola', 2, :'s_sorak', 3),
  'achievements', jsonb_build_array(jsonb_build_object('placement', 'johan', 'kind', 'berkumpulan', 'student_ids', jsonb_build_array(:'s_bola')))
)) as prog \gset
select t_assert((select involvement = 3 from program_participants where program_id = :'prog' and student_id = :'s_sorak'), 'supporter stored as jenis III');
select t_assert((select involvement = 1 from program_participants where program_id = :'prog' and student_id = :'s_bola'), 'a placed student is always jenis I');
select save_program(jsonb_build_object(
  'id', :'prog', 'school_id', :'sk', 'year', 2026, 'type', 'kejohanan', 'name', 'MSSD BOLA SEPAK', 'level', 'daerah',
  'start_date', '2026-04-01', 'venue', 'STADIUM', 'prepared_by_name', 'SANI',
  'participant_ids', jsonb_build_array(:'s_bola', :'s_sorak'), 'involvement', jsonb_build_object(:'s_sorak', 9)
)) \g /dev/null
select t_assert((select bool_and(involvement = 1) and count(*) = 2 from program_participants where program_id = :'prog'),
  'invalid or missing jenis defaults to I');
select save_program(jsonb_build_object(
  'id', :'prog', 'school_id', :'sk', 'year', 2026, 'type', 'kejohanan', 'name', 'MSSD BOLA SEPAK', 'level', 'daerah',
  'start_date', '2026-04-01', 'venue', 'STADIUM', 'prepared_by_name', 'SANI',
  'participant_ids', jsonb_build_array(:'s_sorak'), 'involvement', '"bukan objek"'::jsonb
)) \g /dev/null
select t_assert((select count(*) = 1 from program_participants where program_id = :'prog'), 'malformed involvement is ignored, save still works');

-- 5. Subscription lock on ekstra kurikulum -----------------------------------------
reset role;
update schools set plan_expires_at = now() - interval '20 days' where id = :'sk';
set role authenticated;
select t_login(:rani, 'rani@sekolah-k.edu.my');
select t_assert(save_pajsk_extras(:'sk', 2026::smallint, jsonb_build_array(
  jsonb_build_object('student_id', :'s_bola', 'element', 'anugerah_khas', 'marks', 8))) = 1, 'expired: correcting ekstra still works');
select t_expect_fail(format($q$select save_pajsk_extras('%s', 2026::smallint, '[{"student_id":"%s","element":"nilam","marks":3}]')$q$, :'sk', :'s_sorak'),
  'expired: new ekstra entries refused (KH402)');

\echo ALL PAJSK KPM TESTS PASSED
