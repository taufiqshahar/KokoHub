-- Synthetic load: 100 schools × 1,000 students (psql -v schools=N -v students=N for less), 39 units each (13 per PAJSK component) and
-- 40 teachers advising them, 16 meetings per unit, every student in one unit per component → 4.8 M attendance rows.
-- Users: school N's teacher has user id = school id; school 43 also has an admin.
\if :{?schools} \else \set schools 100 \endif
\if :{?students} \else \set students 1000 \endif
set session_replication_role = replica;  -- seed fast: no triggers / FK checks
insert into public.schools (id, name, level, current_year)
select ('00000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, 'SMK BENCH ' || i, 'menengah', 2027 from generate_series(1, :schools) i;
insert into public.school_members (school_id, user_id, role)
select id, id, 'teacher' from public.schools;
insert into public.school_members (school_id, user_id, role)
select id, '00000000-0000-0000-0000-0000000000ad', 'admin' from public.schools where id = '00000000-0000-0000-0000-000000000043';
create temp table c (comp public.component, k int);
insert into c values ('KP',0),('SP',1),('PBB',2);
insert into public.units (id, school_id, component, name)
select gen_random_uuid(), s.id, c.comp, 'UNIT ' || c.comp || ' ' || j from public.schools s, c, generate_series(1, 13) j;
-- 40 teachers per school, each advising one unit (two units have two advisors)
insert into public.teachers (id, school_id, name)
select gen_random_uuid(), s.id, 'GURU ' || j from public.schools s, generate_series(1, 40) j;
insert into public.unit_advisors (school_id, unit_id, teacher_id, year)
select t.school_id, u.id, t.id, 2027
from (select t.*, row_number() over (partition by school_id order by id) rn from public.teachers t) t
join (select u.*, row_number() over (partition by school_id order by id) rn from public.units u) u
  on u.school_id = t.school_id and u.rn = 1 + (t.rn - 1) % 39;
insert into public.students (id, school_id, name, grade, class_name)
select gen_random_uuid(), s.id, 'MURID ' || j, 1 + j % 5, (1 + j % 5) || ' K' || (j % 6) from public.schools s, generate_series(1, :students) j;
-- each student joins one unit per component
insert into public.memberships (school_id, year, student_id, unit_id, component)
select st.school_id, 2027, st.id, u.id, u.component
from (select st.*, row_number() over (partition by school_id order by id) rn from public.students st) st
cross join c
join lateral (select u.* from public.units u where u.school_id = st.school_id and u.component = c.comp
              order by u.name offset (st.rn % 13) limit 1) u on true;
insert into public.meetings (id, school_id, year, unit_id, meeting_no, date, objective, reflection, prepared_by_name, prepared_by_title)
select gen_random_uuid(), u.school_id, 2027, u.id, n, date '2027-02-01' + n * 14, 'Objektif ' || n, 'Refleksi perjumpaan', 'GURU', 'Guru Penasihat'
from public.units u, generate_series(1, 16) n;
insert into public.attendance (school_id, meeting_id, student_id, present)
select m.school_id, m.id, ms.student_id, random() < .85
from public.meetings m join public.memberships ms on ms.unit_id = m.unit_id and ms.year = m.year;
set session_replication_role = origin;
analyze;
select (select count(*) from public.students) students, (select count(*) from public.memberships) memberships,
       (select count(*) from public.meetings) meetings, (select count(*) from public.attendance) attendance,
       pg_size_pretty(pg_database_size(current_database())) db_size;
